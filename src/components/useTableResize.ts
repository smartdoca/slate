import { useLayoutEffect, useRef, useReducer, type PointerEvent, type RefObject } from 'react'
import type { TableCommand } from '../tableCommands'
import type { TableElement, TableRowElement } from '../types'

export function useTableResize(
  tableRef: RefObject<HTMLTableElement | null>,
  element: TableElement,
  readOnly: boolean,
  runCommand: (command: TableCommand) => void,
) {
  const cancel = useRef<(() => void) | null>(null)
  // If release matches the last preview, ResizeObserver sees no further change.
  const [revision, remeasure] = useReducer((value: number) => value + 1, 0)
  // A replaced table or permission change invalidates the captured geometry.
  useLayoutEffect(() => () => cancel.current?.(), [element, readOnly])

  function start(event: PointerEvent<HTMLElement>, axis: 'column' | 'row', index: number) {
    const table = tableRef.current
    const canvas = table?.parentElement
    if (!table || !canvas || readOnly || cancel.current || event.button !== 0) return
    const column = axis === 'column'
    const target = column ? table.querySelector('colgroup')?.querySelectorAll('col')[index] : table.rows[index]
    if (!target) return
    const model = column ? element.columns[index] : element.children[index] as TableRowElement
    const handle: HTMLElement = event.currentTarget
    const { pointerId } = event
    event.preventDefault()
    handle.setPointerCapture(pointerId)

    const dimension = column ? 'width' : 'height'
    const coordinate = column ? 'clientX' : 'clientY'
    const origin = event[coordinate]
    // Columns have explicit widths. A <col> need not have a layout box.
    const initial = column ? element.columns[index].width : target.getBoundingClientRect().height
    const originalSize = target.style[dimension]
    const originalWidth = table.style.width
    const otherWidth = column ? parseFloat(originalWidth) - initial : 0
    const sizeAt = (e: globalThis.PointerEvent) => Math.max(column ? 72 : 34, Math.round(initial + e[coordinate] - origin))
    let size = initial
    let frame = 0
    const listeners = new AbortController()
    const options = { signal: listeners.signal }

    // Preview only the affected DOM nodes. Running a table command here would
    // reconcile the entire document and record each intermediate size.
    let paintedSize = initial
    const paint = () => {
      paintedSize = size
      frame = 0
      target.style[dimension] = `${size}px`
      if (column) {
        table.style.width = canvas.style.width = `${otherWidth + size}px`
        handle.style.translate = `${size - initial}px 0`
      } else {
        // Wrapped cell contents can keep a row taller than its requested height.
        handle.style.translate = `0 ${target.getBoundingClientRect().height - initial}px`
      }
    }
    const reset = () => {
      listeners.abort()
      cancelAnimationFrame(frame)
      cancel.current = null
      handle.style.translate = ''
      if (target.style[dimension] === `${paintedSize}px`) target.style[dimension] = originalSize
      if (column) {
        const previewWidth = `${otherWidth + paintedSize}px`
        if (table.style.width === previewWidth) table.style.width = originalWidth
        if (canvas.style.width === previewWidth) canvas.style.width = originalWidth
      }
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
    }
    cancel.current = reset
    handle.addEventListener('pointermove', e => {
      if (e.pointerId !== pointerId) return
      size = sizeAt(e)
      if (!frame) frame = requestAnimationFrame(paint)
    }, options)
    handle.addEventListener('pointerup', e => {
      if (e.pointerId !== pointerId) return
      const finalSize = sizeAt(e)
      reset()
      if (e[coordinate] === origin || finalSize === Math.round(initial)) return
      remeasure()
      runCommand({ type: column ? 'resizeColumn' : 'resizeRow', tableId: element.id, id: model.id, size: finalSize })
    }, options)
    const abort = (e: globalThis.PointerEvent) => { if (e.pointerId === pointerId) reset() }
    handle.addEventListener('pointercancel', abort, options)
    handle.addEventListener('lostpointercapture', abort, options)
    window.addEventListener('blur', reset, options)
  }

  return { start, revision, active: () => cancel.current !== null }
}
