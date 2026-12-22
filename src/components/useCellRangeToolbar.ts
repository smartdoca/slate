import { useLayoutEffect, useState, type RefObject } from 'react'
import { Transforms } from 'slate'
import type { CellRange } from '../table'
import type { RichEditor } from '../types'

export function useCellRangeToolbar(editor: RichEditor, tableRef: RefObject<HTMLTableElement | null>, range: CellRange | null, dragging: RefObject<boolean>) {
  const [ready, setReady] = useState<CellRange | null>(null)
  useLayoutEffect(() => {
    const table = tableRef.current
    if (!table || !range) return
    const doc = table.ownerDocument
    const root = table.closest('[data-slate-editor]')
    let frame = 0
    // The browser can start another text range after pointerenter selected cells.
    const clearText = () => {
      const selection = doc.getSelection()
      if (!selection?.anchorNode || !root?.contains(selection.anchorNode)) return
      selection.removeAllRanges()
      if (editor.selection) Transforms.deselect(editor)
    }
    const blockDrag = (event: MouseEvent) => {
      if (dragging.current && (event.buttons & 1)) event.preventDefault()
    }
    const reveal = () => {
      frame = requestAnimationFrame(() => {
        clearText()
        setReady(range)
      })
    }
    const events = new AbortController()
    const capture = { capture: true, signal: events.signal }
    doc.addEventListener('selectionchange', clearText, capture)
    clearText()
    if (dragging.current) {
      const cancel = () => events.abort()
      doc.addEventListener('pointercancel', cancel, capture)
      doc.defaultView?.addEventListener('blur', cancel, capture)
      doc.addEventListener('mousemove', blockDrag, capture)
      doc.addEventListener('pointerup', reveal, { ...capture, once: true })
    } else reveal()
    return () => {
      events.abort()
      cancelAnimationFrame(frame)
    }
  }, [editor, tableRef, range, dragging])
  return range !== null && range === ready
}
