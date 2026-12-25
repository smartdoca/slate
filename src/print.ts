export const printControls =
  "textarea, select, .katex-mathml, .sk-block-gutter, .sk-column-header, .sk-column-resizer, .sk-column-actions, .sk-table-resizers, .sk-table-selection, .sk-image-resizer, .sk-code-slate-value, .sk-code-actions, .sk-mermaid-views, [data-slate-zero-width]";
export function isPrintPending(root: HTMLElement) {
  return !!root.querySelector(".sk-diagram-loading");
}
export function isPrintTodo(node: Element) {
  return node.matches(".sk-todo > button");
}
export function isPrintPlaceholder(node: Element) {
  return node.classList.contains("sk-block-placeholder");
}
export function stylePrintElement(original: Element, copy: HTMLElement) {
  if (
    original.matches(
      "p, h1, h2, h3, h4, h5, pre, table, .sk-block-frame, .sk-editable, .sk-table-block, .sk-table-scroll, .sk-table-canvas",
    )
  )
    copy.style.height = "auto";
  if (
    original.matches(
      ".sk-mermaid, .sk-mermaid-panes, .sk-mermaid-figure, .sk-mermaid-scroll, .sk-mermaid-preview, .sk-mermaid-preview img",
    )
  ) {
    copy.style.height = "auto";
    copy.style.minWidth = "0";
    copy.style.maxWidth = "100%";
  }
}
export function finishPrintLayout(clone: HTMLElement) {
  for (const code of Array.from(
    clone.querySelectorAll<HTMLElement>(".sk-code-highlight"),
  ))
    Object.assign(code.style, {
      position: "static",
      transform: "none",
      height: "auto",
      whiteSpace: "pre-wrap",
    });
  for (const body of Array.from(
    clone.querySelectorAll<HTMLElement>(".sk-code-body"),
  ))
    body.style.height = "auto";
}
