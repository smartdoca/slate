import { Element as SlateElement, Transforms } from "slate";
import { ReactEditor } from "slate-react";
import type { Range, Point } from "slate";
import type { RichTextEditorHandle, RichEditor } from "./types";
export function codeFingerprint(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++)
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}
// Code is an independent native textarea, not a Slate text leaf. Measure a mirror
// with identical typography; never focus it or write to the actual code editor.
export function codeCaret(
  host: HTMLElement,
  point: { blockId: string; fingerprint: string; offset: number },
): DOMRect | null {
  const input = host.querySelector<HTMLTextAreaElement>(
    `[data-block-id="${CSS.escape(point.blockId)}"] .sk-code-editor`,
  );
  if (
    !input ||
    codeFingerprint(input.value) !== point.fingerprint ||
    point.offset > input.value.length
  )
    return null;
  const style = getComputedStyle(input),
    box = input.getBoundingClientRect();
  const mirror = document.createElement("div"),
    marker = document.createElement("span");
  mirror.setAttribute("aria-hidden", "true");
  for (const key of [
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "line-height",
    "letter-spacing",
    "tab-size",
    "text-indent",
    "text-transform",
    "padding-top",
    "padding-left",
    "padding-right",
    "padding-bottom",
    "border-top-width",
    "border-left-width",
    "border-right-width",
    "border-bottom-width",
    "box-sizing",
    "word-break",
    "overflow-wrap",
  ])
    mirror.style.setProperty(key, style.getPropertyValue(key));
  Object.assign(mirror.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${box.width}px`,
    whiteSpace: input.wrap === "off" ? "pre" : "pre-wrap",
    borderStyle: "solid",
    visibility: "hidden",
  });
  mirror.textContent = input.value.slice(0, point.offset);
  marker.textContent = "\u200b";
  mirror.append(
    marker,
    document.createTextNode(input.value.slice(point.offset)),
  );
  document.body.append(mirror);
  try {
    const m = mirror.getBoundingClientRect(),
      r = marker.getBoundingClientRect();
    const x = box.left + r.left - m.left - input.scrollLeft;
    const y = box.top + r.top - m.top - input.scrollTop;
    if (x < box.left || x > box.right || y < box.top || y >= box.bottom)
      return null;
    return new DOMRect(x, y, 0, r.height || parseFloat(style.lineHeight) || 20);
  } finally {
    mirror.remove();
  }
}
// Readonly Slate does not always mirror the browser selection into editor.selection.
export function selectedTextRange(
  editor: RichTextEditorHandle["editor"],
  host: HTMLElement | null,
) {
  const selection = window.getSelection();
  if (
    !selection ||
    selection.isCollapsed ||
    !host?.contains(selection.anchorNode) ||
    !host.contains(selection.focusNode)
  )
    return null;
  try {
    return ReactEditor.toSlateRange(editor, selection, {
      exactMatch: false,
      suppressThrow: true,
    });
  } catch {
    return null;
  }
}

export function textRangeRects(editor: RichEditor, range: Range) {
  return Array.from(ReactEditor.toDOMRange(editor, range).getClientRects());
}

// A host overlay is outside the table and does not inherit its clipping.
function tableScrollport(range: globalThis.Range) {
  const node = range.commonAncestorContainer;
  const element = node.nodeType === 1 ? node as Element : node.parentElement;
  return element?.closest<HTMLElement>(".sk-table-scroll");
}

export function visibleTextRangeRects(editor: RichEditor, range: Range) {
  const dom = ReactEditor.toDOMRange(editor, range);
  const rects = Array.from(dom.getClientRects());
  const bounds = tableScrollport(dom)?.getBoundingClientRect();
  if (!bounds) return rects;
  return rects.flatMap(rect => {
    const left = Math.max(bounds.left, rect.left);
    const top = Math.max(bounds.top, rect.top);
    const width = Math.min(bounds.right, rect.right) - left;
    const height = Math.min(bounds.bottom, rect.bottom) - top;
    return width > 0 && height > 0 ? [new DOMRect(left, top, width, height)] : [];
  });
}

/** Reveal a table quote without moving focus, the selection or the host page. */
export function revealTableTextRange(editor: RichEditor, range: Range) {
  const dom = ReactEditor.toDOMRange(editor, range);
  const scroll = tableScrollport(dom);
  if (!scroll) return;
  const rect = Array.from(dom.getClientRects()).find(r => r.width > 0);
  if (!rect) return;
  const bounds = scroll.getBoundingClientRect();
  const left = rect.left - bounds.left;
  const right = rect.right - bounds.right;
  if (left < 0 || right > 0) {
    scroll.scrollLeft += left < 0 || rect.width >= bounds.width - 16 ? left - 8 : right + 8;
  }
}

export function textCaret(editor: RichEditor, focus: Point) {
  const r = textRangeRects(editor, { anchor: focus, focus })[0];
  if (r?.height) return r;
  const [node] = ReactEditor.toDOMPoint(editor, focus);
  return (
    node.nodeType === 1 ? (node as HTMLElement) : node.parentElement
  )?.getBoundingClientRect();
}

export function activeCodePositions(host: HTMLElement | null) {
  const active = document.activeElement;
  if (
    active instanceof HTMLTextAreaElement &&
    active.matches(".sk-code-editor") &&
    host?.contains(active)
  ) {
    const blockId =
      active.closest<HTMLElement>("[data-block-id]")?.dataset.blockId;
    if (blockId) {
      const fingerprint = codeFingerprint(active.value);
      const backward = active.selectionDirection === "backward";
      return {
        anchor: {
          blockId,
          kind: "code" as const,
          offset: backward ? active.selectionEnd : active.selectionStart,
          fingerprint,
        },
        focus: {
          blockId,
          kind: "code" as const,
          offset: backward ? active.selectionStart : active.selectionEnd,
          fingerprint,
        },
      };
    }
  }
  return null;
}

export function selectMediaNode(editor: RichEditor, el: HTMLElement) {
  const slateNode =
    el.closest<HTMLElement>('[data-slate-node="element"]') ?? el;
  try {
    const node = ReactEditor.toSlateNode(editor, slateNode);
    if (!SlateElement.isElement(node)) return;
    Transforms.select(editor, ReactEditor.findPath(editor, node));
  } catch {
    /* The image node can unmount between the click and the action. */
  }
}

export function selectionBounds(editor: RichEditor, range: Range) {
  return ReactEditor.toDOMRange(editor, range).getBoundingClientRect();
}

const mediaCommentTargets = [
  ".sk-image",
  ".sk-video",
  ".sk-attachment",
  ".sk-diagram-figure",
  ".sk-mermaid-figure",
];
export const mediaSelector = mediaCommentTargets.join(", ");
export const selectedMediaSelector = mediaCommentTargets
  .map((target) => `${target}.is-selected`)
  .join(", ");

export function selectDropTarget(
  editor: RichEditor,
  event: Parameters<typeof ReactEditor.findEventRange>[1],
) {
  Transforms.select(editor, ReactEditor.findEventRange(editor, event));
}
