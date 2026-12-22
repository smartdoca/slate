import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { Element as SlateElement, Node, Path, Transforms } from 'slate'
import { DOMEditor } from 'slate-dom'
import type { RichEditor } from './types'

// The pointer can be over padding or the gap between blocks. Resolve that
// space within the cell, never against the frame of its enclosing table.
function dropFrame(root: HTMLElement, x: number, y: number) {
  const hit = root.ownerDocument.elementFromPoint(x, y)
  if (!hit || hit.closest('[data-slate-editor]') !== root || hit.closest('.sk-block-gutter, .sk-table-boundary, input, textarea, button, a')) return
  const cell = hit.closest('td')
  const frame = hit.closest<HTMLElement>('.sk-block-frame')
  if (frame && (!cell || cell.contains(frame))) return frame
  // Gaps on the page are narrow. Probe their edges instead of measuring
  // every preceding block in a long document on each pointer movement.
  if (!cell) {
    for (const offset of [5, -5, 16, -16]) {
      const neighbor = root.ownerDocument.elementFromPoint(x, y + offset)?.closest<HTMLElement>('.sk-block-frame')
      if (neighbor && root.contains(neighbor) && !neighbor.closest('td')) return neighbor
    }
    return
  }
  const container = cell.querySelector('.sk-table-cell-content')
  if (!container) return
  const blocks = container.querySelectorAll<HTMLElement>(':scope > .sk-block-frame')
  for (const block of blocks) {
    const rect = block.getBoundingClientRect()
    if (rect.height && rect.bottom >= y) return block
  }
  return blocks[blocks.length - 1]
}

export function useMediaMove(editor: RichEditor, readOnly: boolean, firstLineTitle: boolean, revision: number, clearSelection: () => void) {
  const cancel = useRef<(() => void) | null>(null)
  const dragged = useRef(false)
  // A remote edit can replace the source or change the meaning of a path.
  useLayoutEffect(() => () => cancel.current?.(), [editor, readOnly, firstLineTitle, revision])

  function start(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    cancel.current?.()
    dragged.current = false
    if (readOnly || event.pointerType === 'touch' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as Element
    if (target.closest('button:not(.sk-mermaid-preview), a, input, textarea, figcaption, .sk-resource-failure')) return
    const surface = target.closest<HTMLElement>('.sk-image, .sk-attachment, .sk-diagram-figure, .sk-mermaid-preview')
    const root: HTMLDivElement = event.currentTarget
    if (!surface || !root.contains(surface)) return
    const source = DOMEditor.toSlateNode(editor, surface)
    if (!SlateElement.isElement(source) || !editor.isVoid(source)) return
    const at = DOMEditor.findPath(editor, source)
    const snapshot = editor.children
    const { pointerId, clientX, clientY } = event
    const controller = new AbortController()
    const options = { capture: true, signal: controller.signal }
    let marker: HTMLElement | undefined
    let position: PointerEvent | undefined
    function stop() {
      controller.abort()
      if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId)
      marker?.removeAttribute('data-media-drop')
      surface?.removeAttribute('data-media-drag')
      root.removeAttribute('data-media-moving')
      cancel.current = null
    }
    function destination(e: PointerEvent) {
      const frame = dropFrame(root, e.clientX, e.clientY)
      if (!frame || snapshot !== editor.children || Node.get(editor, at) !== source) return
      const path = DOMEditor.findPath(editor, DOMEditor.toSlateNode(editor, frame))
      if (Path.equals(path, at)) return
      const rect = frame.getBoundingClientRect()
      const before = e.clientY < rect.top + rect.height / 2
      const to = before ? path.slice() : Path.next(path)
      // Slate expects the final sibling index, but transforms ancestor
      // indices itself when moving a top-level block into a later table.
      if (Path.isSibling(at, path) && Path.isBefore(at, path)) to[to.length - 1]--
      if (Path.equals(at, to) || (firstLineTitle && to[0] === 0)) return
      return { frame, to, side: before ? 'before' : 'after' }
    }
    function move(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      if (!(e.buttons & 1)) return stop()
      if (!dragged.current) {
        if (Math.hypot(e.clientX - clientX, e.clientY - clientY) < 5) return
        dragged.current = true
        root.setPointerCapture(pointerId)
        root.dataset.mediaMoving = ''
        surface!.dataset.mediaDrag = ''
      }
      e.preventDefault()
      position = e
      showDestination()
    }
    function showDestination() {
      if (!position) return
      const drop = destination(position)
      if (marker !== drop?.frame) marker?.removeAttribute('data-media-drop')
      marker = drop?.frame
      if (drop && drop.frame.dataset.mediaDrop !== drop.side) drop.frame.dataset.mediaDrop = drop.side
    }
    function finish(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      const drop = dragged.current && destination(e)
      stop()
      if (!drop) return
      clearSelection()
      Transforms.moveNodes(editor, { at, to: drop.to })
    }
    cancel.current = stop
    const view = root.ownerDocument.defaultView!
    view.addEventListener('scroll', showDestination, options)
    view.addEventListener('pointermove', move, options)
    view.addEventListener('pointerup', finish, options)
    view.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) stop() }, options)
    root.addEventListener('lostpointercapture', e => { if (e.pointerId === pointerId) stop() }, options)
    view.addEventListener('blur', stop, { signal: controller.signal })
    view.addEventListener('keydown', e => { if (e.key === 'Escape') stop() }, options)
  }
  function suppressPreview(event: React.MouseEvent) {
    if (dragged.current && event.detail) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  return { start, suppressPreview }
}
