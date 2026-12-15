import type { CodeSelection } from './types'

const codeBlockSelector = '.sk-block-code-block[data-block-id]'

export function blockElement(root: HTMLElement | null, blockId: string) {
  return root?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`) ?? null
}

function codeInput(root: HTMLElement | null, blockId: string) {
  const block = blockElement(root, blockId)
  return block?.matches(codeBlockSelector) ? block.querySelector<HTMLTextAreaElement>('.sk-code-editor') : null
}

export function getCodeSelection(root: HTMLElement | null): CodeSelection | null {
  const input = root?.ownerDocument.activeElement
  if (!(input instanceof HTMLTextAreaElement) || !root?.contains(input) || !input.matches('.sk-code-editor')) return null
  const blockId = input.closest<HTMLElement>(codeBlockSelector)?.dataset.blockId
  if (!blockId) return null
  return { blockId, value: input.value, start: input.selectionStart, end: input.selectionEnd }
}

function codeRange(input: HTMLTextAreaElement, start: number, end: number) {
  // The syntax layer shares the native input's typography and horizontal scroll.
  const mirror = input.parentElement?.querySelector('.sk-code-highlight code')
  if (!mirror || mirror.textContent !== input.value || start < 0 || start >= end || end > input.value.length) return null

  const range = input.ownerDocument.createRange()
  const text = input.ownerDocument.createTreeWalker(mirror, NodeFilter.SHOW_TEXT)
  let offset = 0
  let started = false
  for (let node = text.nextNode(); node; node = text.nextNode()) {
    const limit = offset + (node as Text).length
    if (!started && start < limit) {
      range.setStart(node, start - offset)
      started = true
    }
    if (started && end <= limit) {
      range.setEnd(node, end - offset)
      return range
    }
    offset = limit
  }
  return null
}

export function codeRangeRects(root: HTMLElement | null, blockId: string, start: number, end: number): DOMRect[] {
  const input = codeInput(root, blockId)
  if (!input?.clientWidth) return []
  const range = codeRange(input, start, end)
  if (!range) return []
  const box = input.getBoundingClientRect()
  const right = box.left + input.clientWidth
  const bottom = box.top + input.clientHeight
  return Array.from(range.getClientRects()).flatMap(rect => {
    const x = Math.max(rect.left, box.left)
    const y = Math.max(rect.top, box.top)
    const width = Math.min(Math.max(rect.right, rect.left + 1), right) - x
    const height = Math.min(rect.bottom, bottom) - y
    return width > 0 && height > 0 ? [new DOMRect(x, y, width, height)] : []
  })
}

export function revealCodeRange(root: HTMLElement | null, blockId: string, start: number, end: number) {
  const element = codeInput(root, blockId)
  if (!element) return null
  const rect = Array.from(codeRange(element, start, end)?.getClientRects() ?? []).find(box => box.height > 0)
  if (rect) {
    const box = element.getBoundingClientRect()
    const padding = parseFloat(getComputedStyle(element).paddingInlineStart) || 0
    const x = Math.max(box.left + padding, Math.min(box.left + element.clientWidth - padding, rect.left))
    if (x !== rect.left) element.scrollLeft += rect.left - x
  }
  return { element, rect }
}
