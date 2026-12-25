import {
  createEditor,
  Editor,
  Element,
  Node,
  Transforms,
  Text,
  type Point,
} from "slate";
import type { YjsDocument } from "./yjs";
import { createId } from "./ids";
export function setDocumentTitle(runtime: YjsDocument, title: string) {
  const value = runtime.getValue();
  const first = value[0];
  if (first && "type" in first && first.type === "paragraph") {
    // Use native text replacement so retained title text keeps its marks and
    // links; newly typed text inherits the format at the replacement point.
    const editor = createEditor();
    const inlineTypes = new Set<string>(
      runtime.inlineCodecs.map((codec) => codec.type),
    );
    editor.isInline = (node) =>
      node.type === "link" || inlineTypes.has(node.type);
    editor.isVoid = (node) => inlineTypes.has(node.type);
    editor.children = [structuredClone(first)];
    const original = Array.from(Node.string(first)),
      replacement = Array.from(title);
    let prefix = 0,
      suffix = 0;
    while (
      prefix < original.length &&
      prefix < replacement.length &&
      original[prefix] === replacement[prefix]
    )
      prefix++;
    while (
      suffix < original.length - prefix &&
      suffix < replacement.length - prefix &&
      original[original.length - suffix - 1] ===
        replacement[replacement.length - suffix - 1]
    )
      suffix++;
    const start = original.slice(0, prefix).join("").length;
    const end = original.slice(0, original.length - suffix).join("").length;
    const point = (offset: number): Point => {
      for (const [leaf, path] of Node.texts(editor)) {
        if (offset <= leaf.text.length) return { path, offset };
        offset -= leaf.text.length;
      }
      return Editor.end(editor, [0]);
    };
    const hasAtom = Array.from(Node.descendants(first)).some(
      ([node]) => Element.isElement(node) && editor.isVoid(node),
    );
    Transforms.insertText(
      editor,
      hasAtom
        ? title
        : replacement.slice(prefix, replacement.length - suffix).join(""),
      {
        at: hasAtom
          ? Editor.range(editor, [0])
          : { anchor: point(start), focus: point(end) },
      },
    );
    runtime.acceptEditorValue(value, [editor.children[0]!, ...value.slice(1)]);
  } else
    runtime.execute({
      type: "insertBlock",
      block: {
        id: createId(),
        type: "paragraph",
        title: "h1",
        children: [{ text: title }],
      },
    });
}
function layoutStructure(block: Element) {
  if (block.type === "columns")
    return block.children.map((column) => column.id);
  if (block.type === "table")
    return {
      columns: block.columns,
      merges: block.merges,
      rows: block.children.map((row) => {
        if (!Element.isElement(row)) return;
        return [
          row.id,
          ...row.children.map((cell) =>
            Element.isElement(cell) ? cell.id : null,
          ),
        ];
      }),
    };
}

export function restoreRichValue(
  candidate: YjsDocument,
  snapshot: YjsDocument,
  isDeepStrictEqual: (a: unknown, b: unknown) => boolean,
) {
  const target = snapshot.getValue();
  const layouts = new Map(
    target
      .filter((node) => Element.isElement(node))
      .filter((block) => block.type === "table" || block.type === "columns")
      .map((block) => [block.id, layoutStructure(block)]),
  );
  // Work only on the isolated candidate. The reconciler inserts each changed
  // layout as one block with its snapshot IDs. Peers receive one combined delta.
  const current = candidate.getValue();
  let removed = false;
  for (const block of current) {
    if (!Element.isElement(block) || !layouts.has(block.id)) continue;
    if (!isDeepStrictEqual(layoutStructure(block), layouts.get(block.id))) {
      candidate.execute({ type: "deleteBlock", blockId: block.id });
      removed = true;
    }
  }
  candidate.acceptEditorValue(removed ? candidate.getValue() : current, target);
}

export class TextOperationError extends Error {}
function invalid(message: string): never {
  throw new TextOperationError(message);
}
export function applyTextOperation(
  runtime: YjsDocument,
  op: { blockId: string; index: number; length: number } & (
    | { type: "link"; url: string }
    | {
        type: "formatText";
        style: Partial<import("./types").RichText>;
        unset?: string[];
      }
  ),
) {
  const before = runtime.getValue(),
    editor = createEditor();
  editor.isInline = (node) => node.type === "link";
  editor.children = structuredClone(before);
  const entry = [...Node.nodes(editor)].find(
    ([node]) => (node as any).id === op.blockId,
  );
  if (!entry || Text.isText(entry[0])) invalid("文字块不存在");
  const [block, path] = entry;
  if (
    [...Node.elements(block)].some(
      ([n, p]) => p.length > 0 && (n as any).type !== "link",
    )
  )
    invalid("含原子元素的文字区域需缩小范围");
  const leaves = [...Node.texts(block)],
    total = leaves.reduce((n, [leaf]) => n + leaf.text.length, 0);
  if (
    !Number.isInteger(op.index) ||
    !Number.isInteger(op.length) ||
    op.index < 0 ||
    op.length < 1 ||
    op.index + op.length > total
  )
    invalid(op.type === "link" ? "链接范围无效" : "格式范围无效");
  if (op.type === "formatText") {
    const allowed = [
      "bold",
      "italic",
      "underline",
      "strikethrough",
      "code",
      "fontSize",
      "fontFamily",
      "color",
      "backgroundColor",
    ];
    if (
      !op.style ||
      Object.keys(op.style).some((k) => !allowed.includes(k)) ||
      (op.unset ?? []).some((k: string) => !allowed.includes(k))
    )
      invalid("文字格式无效");
  }
  const point = (offset: number) => {
    for (const [leaf, p] of leaves) {
      if (offset <= leaf.text.length) return { path: [...path, ...p], offset };
      offset -= leaf.text.length;
    }
    invalid(op.type === "link" ? "链接范围无效" : "格式范围无效");
  };
  const at = {
    anchor: point(op.index),
    focus: point(op.index + op.length),
  };
  const range = Editor.rangeRef(editor, at, { affinity: "inward" });
  try {
    if (op.type === "link") {
      Transforms.unwrapNodes(editor, {
        at,
        match: (n) => (n as any).type === "link",
        split: true,
      });
      if (range.current)
        Transforms.wrapNodes(
          editor,
          {
            id: createId(),
            type: "link",
            url: op.url,
            children: [],
          },
          { at: range.current, split: true },
        );
    } else {
      Transforms.setNodes(editor, op.style, {
        at,
        match: Text.isText,
        split: true,
      });
      if (op.unset?.length && range.current)
        Transforms.unsetNodes(editor, op.unset, {
          at: range.current,
          match: Text.isText,
          split: true,
        });
    }
  } finally {
    range.unref();
  }
  runtime.acceptEditorValue(before, editor.children);
}
