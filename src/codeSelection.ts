import { flushSync } from 'react-dom'
import type { CodeSelection } from './types'

const codeBlockSelector = ':is(.sk-block-code-block, .sk-block-mermaid)[data-block-id]'
const sourceReveals = new WeakMap<HTMLElement, () => void>()

export function registerCodeSourceReveal(block: HTMLElement, reveal: () => void) {
  sourceReveals.set(block, reveal)
  return () => { sourceReveals.delete(block) }
}

export function blockElement(root: HTMLElement | null, blockId: string) {
  return root?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`) ?? null
}

function codeInput(block: HTMLElement | null) {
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
  // Both source mirrors share the native input's typography and scroll offset.
  const mirror = input.parentElement?.querySelector('[data-code-range-source]')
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
  const input = codeInput(blockElement(root, blockId))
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
  const block = blockElement(root, blockId)
  if (!block) return null
  let element = codeInput(block)
  if (!element) {
    const reveal = sourceReveals.get(block)
    if (reveal) flushSync(reveal)
    element = codeInput(block)
  }
  if (!element) return null
  if (!element.clientWidth) return { element }
  const rect = Array.from(codeRange(element, start, end)?.getClientRects() ?? []).find(box => box.height > 0)
  if (!rect) return { element }

  const box = element.getBoundingClientRect()
  const style = getComputedStyle(element)
  const paddingX = parseFloat(style.paddingInlineStart) || 0
  const paddingY = parseFloat(style.paddingBlockStart) || 0
  const x = Math.max(box.left + paddingX, Math.min(box.left + element.clientWidth - paddingX, rect.left))
  const y = Math.max(box.top + paddingY, Math.min(box.top + element.clientHeight - paddingY - rect.height, rect.top))
  const { scrollLeft, scrollTop } = element
  if (x !== rect.left) element.scrollLeft += rect.left - x
  if (y !== rect.top) element.scrollTop += rect.top - y
  return { element, rect: new DOMRect(rect.x + scrollLeft - element.scrollLeft,
    rect.y + scrollTop - element.scrollTop, rect.width, rect.height) }
}
