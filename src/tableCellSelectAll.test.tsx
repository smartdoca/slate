// @vitest-environment jsdom
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor, Transforms } from 'slate'
import { expect, it, vi } from 'vitest'
import { createTableBlock } from './api'
import { BLOCK_CLIPBOARD_MIME } from './clipboard'
import { RichTextEditor } from './RichTextEditor'
import type { RichTextEditorHandle, TableCellElement, TableRowElement } from './types'

it('selects and copies only the blocks in the current table cell, including on repeat', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const table = createTableBlock(2, 2)
  const cell = (table.children[1] as TableRowElement).children[0] as TableCellElement
  cell.children = [
    { type: 'paragraph', id: 'first', children: [{ text: 'One' }, { text: ' bold', bold: true }] },
    { type: 'paragraph', id: 'last', children: [{ text: 'Two' }] },
  ]
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host), ref = createRef<RichTextEditorHandle>()
  try {
    await act(async () => root.render(createElement(RichTextEditor, { ref, initialValue: [table] })))
    const editor = ref.current!.editor
    const editable = host.querySelector<HTMLElement>('.sk-editable')!
    Object.defineProperty(editable, 'isContentEditable', { value: true })
    await act(async () => Transforms.select(editor, { path: [0, 1, 0, 1, 0], offset: 1 }))
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'a', ...modifier })
      await act(async () => { editable.dispatchEvent(event) })
      expect(event.defaultPrevented).toBe(true)
      expect(editor.selection).toEqual(Editor.range(editor, [0, 1, 0]))
    }
    const clipboard = new Map<string, string>()
    const copy = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(copy, 'clipboardData', { value: { setData: (type: string, value: string) => clipboard.set(type, value) } })
    await act(async () => { editable.dispatchEvent(copy) })
    expect(clipboard.get('text/plain')).toBe('One bold\nTwo')
    expect(JSON.parse(clipboard.get(BLOCK_CLIPBOARD_MIME)!).blocks).toEqual(cell.children)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
