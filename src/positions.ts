import { Editor, Element, Node, Path, Range, Text, type Point } from "slate";
export function blockOffset(editor: Editor, point: Point) {
  const block = Editor.above(editor, {
    at: point,
    mode: "lowest",
    match: (n) => Element.isElement(n) && Editor.isBlock(editor, n),
  });
  if (!block || !Element.isElement(block[0]))
    throw new Error("Missing text block");
  let offset = 0,
    done = false;
  const walk = (node: Node, path: number[]) => {
    if (done) return;
    if (Text.isText(node)) {
      if (Path.equals(path, point.path)) {
        offset += point.offset;
        done = true;
      } else offset += node.text.length;
    } else if (
      Element.isElement(node) &&
      (String(node.type) === "mention" || Editor.isVoid(editor, node))
    ) {
      if (Path.isAncestor(path, point.path)) done = true;
      else offset++;
    } else if ("children" in node)
      node.children.forEach((n, i) => walk(n, [...path, i]));
  };
  walk(block[0], block[1]);
  return { blockId: block[0].id, offset };
}
export function slatePoint(
  editor: Editor,
  blockId: string,
  offset: number,
): Point | null {
  if (!Number.isSafeInteger(offset) || offset < 0) return null;
  const [block] = Editor.nodes(editor, {
    at: [],
    match: (n) => Element.isElement(n) && n.id === blockId,
  });
  if (!block) return null;
  let result: Point | null = null;
  const walk = (node: Node, path: number[]) => {
    if (result) return;
    if (Text.isText(node)) {
      if (offset <= node.text.length) result = { path, offset };
      else offset -= node.text.length;
    } else if (
      Element.isElement(node) &&
      (String(node.type) === "mention" || Editor.isVoid(editor, node))
    ) {
      if (offset === 0) result = Editor.start(editor, path);
      else offset--;
    } else if ("children" in node)
      node.children.forEach((n, i) => walk(n, [...path, i]));
  };
  walk(block[0], block[1]);
  return result;
}
export function selectionSegments(
  editor: Editor,
  selection: Range,
  wholeBlocks: ReadonlySet<string>,
) {
  const parts: Array<
    { block: Element } | { blockId: string; from: number; to: number }
  > = [];
  for (const [block, path] of Editor.nodes(editor, {
    at: selection,
    voids: true,
    match: (n) =>
      Element.isElement(n) &&
      (wholeBlocks.has(String(n.type)) ||
        (Editor.isBlock(editor, n) &&
          !Editor.hasBlocks(editor, n) &&
          !Editor.isVoid(editor, n))),
  })) {
    if (!Element.isElement(block) || !block.id) continue;
    if (wholeBlocks.has(String(block.type))) {
      const inside =
        Path.equals(selection.anchor.path, path) ||
        Path.isAncestor(path, selection.anchor.path);
      const selected = Range.isCollapsed(selection)
        ? Editor.void(editor, { at: selection })?.[0] === block || inside
        : Boolean(Range.intersection(selection, Editor.range(editor, path)));
      if (selected) parts.push({ block });
      continue;
    }
    if (Range.isCollapsed(selection) || Editor.isVoid(editor, block)) continue;
    const range = Range.intersection(selection, Editor.range(editor, path));
    if (!range || Range.isCollapsed(range)) continue;
    const offset = (point: Point) => blockOffset(editor, point).offset;
    const [start, end] = Range.edges(range),
      from = offset(start),
      to = offset(end);
    if (to > from) parts.push({ blockId: block.id, from, to });
  }
  return parts;
}
