// @vitest-environment jsdom
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor, Transforms } from 'slate'
import { afterEach, expect, it, vi } from 'vitest'
import { visibleTextRangeRects, revealTableTextRange } from './caret'
import { createTableBlock } from './api'
import { RichTextEditor } from './RichTextEditor'
import type { EditorMode, RichTextEditorHandle, TableCellElement, TableRowElement } from './types'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  Reflect.deleteProperty(globalThis.Range.prototype, 'getBoundingClientRect')
  vi.unstubAllGlobals()
})

async function mount(mode: EditorMode = 'edit') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.defineProperty(globalThis.Range.prototype, 'getBoundingClientRect', { configurable: true, writable: true, value: () => new DOMRect() })
  const table = createTableBlock(2, 2)
  const first = (table.children[0] as TableRowElement).children[0] as TableCellElement
  first.children = [{ type: 'paragraph', id: 'intro', children: [{ text: 'Review' }] }]
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host), ref = createRef<RichTextEditorHandle>()
  cleanups.push(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(createElement(RichTextEditor, { ref, mode, locale: 'en', initialValue: [table] })))
  const editor = ref.current!.editor
  await act(async () => Transforms.select(editor, Editor.start(editor, [0, 0, 0])))
  return {
    host, editor, cells: host.querySelectorAll('td'),
    actions: () => host.querySelector<HTMLButtonElement>('button[aria-label="Cell actions"]'),
    menu: () => host.querySelector('.sk-table-context-menu'),
  }
}

async function pointer(target: Element, type: string, pointerType?: string, options?: MouseEventInit) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, buttons: 1, ...options })
  if (pointerType) Object.assign(event, { pointerType })
  await act(async () => { target.dispatchEvent(event) })
  return event
}

it('leaves touch word selection and its native context menu intact even after pointercancel', async () => {
  const { editor, cells, menu, actions } = await mount()
  const text = cells[0].querySelector('[data-slate-string]')!
  await pointer(text, 'pointerdown', 'touch')
  const word = Editor.range(editor, [0, 0, 0])
  await act(async () => Transforms.select(editor, word))
  await pointer(text, 'pointercancel', 'touch')
  // Some browsers report contextmenu as a MouseEvent without pointerType.
  expect((await pointer(text, 'contextmenu')).defaultPrevented).toBe(false)
  expect((await pointer(text, 'contextmenu', 'touch')).defaultPrevented).toBe(false)
  expect(editor.selection).toEqual(word)
  expect(menu()).toBeNull()
  expect(actions()).toBeNull()
})

it('keeps touch panning over empty cells and across rows out of rectangular selection', async () => {
  const { cells, host } = await mount()
  await pointer(cells[2], 'pointerdown', 'touch')
  const swipe = await pointer(cells[2], 'pointerup', 'touch', { clientX: 62 })
  expect(swipe.defaultPrevented).toBe(false)
  await pointer(cells[0], 'pointerdown', 'touch')
  const cross = await pointer(cells[0], 'pointerout', 'touch', { relatedTarget: cells[3] })
  expect(cross.defaultPrevented).toBe(false)
  expect(host.querySelector('.is-cell-selected')).toBeNull()
})

it('opens cell commands explicitly at a touch caret and inserts a row there', async () => {
  const { cells, actions, menu, host } = await mount()
  expect(actions()).toBeNull()
  await pointer(cells[0], 'pointerdown', 'touch')
  await pointer(cells[0], 'pointerup', 'touch')
  expect(actions()).toBeTruthy()
  expect((await pointer(actions()!, 'pointerdown', 'touch')).defaultPrevented).toBe(false)
  await pointer(actions()!, 'click', 'touch')
  expect(menu()).toBeTruthy()
  await pointer(menu()!.querySelector('button')!, 'click', 'touch')
  expect(host.querySelectorAll('tr')).toHaveLength(3)
  expect(host.querySelectorAll('tr')[1].textContent).toContain('Review')
  expect(menu()).toBeNull()
})

it('keeps mouse right-click and cross-cell drag after a touch interaction', async () => {
  const { cells, menu, actions, host } = await mount()
  await pointer(cells[0], 'pointerdown', 'touch')
  await pointer(cells[0], 'pointerup', 'touch')
  await pointer(cells[0], 'pointerdown', 'mouse', { button: 2, buttons: 2 })
  expect((await pointer(cells[0], 'contextmenu', undefined, { button: 2 })).defaultPrevented).toBe(true)
  expect(menu()).toBeTruthy()
  expect(actions()).toBeNull()
  await pointer(cells[0], 'pointerdown', 'mouse')
  await pointer(cells[0], 'pointerout', 'mouse', { relatedTarget: cells[3] })
  expect(host.querySelectorAll('.is-cell-selected')).toHaveLength(4)
})

it('keeps the native menu and omits cell commands in readonly mode', async () => {
  const { cells, menu, actions } = await mount('readonly')
  await pointer(cells[0], 'pointerdown', 'touch')
  expect((await pointer(cells[0], 'contextmenu', 'touch')).defaultPrevented).toBe(false)
  expect(menu()).toBeNull()
  expect(actions()).toBeNull()
})

it('reveals a right-edge caret inside the scroller when the touch action appears', async () => {
  const { cells, host } = await mount()
  const scroll = host.querySelector<HTMLElement>('.sk-table-scroll')!
  const range = document.createRange()
  range.setStart(cells[0].querySelector('[data-slate-string]')!.firstChild!, 1)
  range.collapse(true)
  range.getBoundingClientRect = () => new DOMRect(330, 36, 0, 15)
  scroll.getBoundingClientRect = () => new DOMRect(16, 20, 288, 240)
  const native = window.getSelection()!
  native.removeAllRanges()
  native.addRange(range)
  await pointer(cells[0], 'pointerdown', 'touch')
  await pointer(cells[0], 'pointerup', 'touch')
  expect(scroll.scrollLeft).toBeGreaterThan(330 - 304)
  expect(host.scrollLeft).toBe(0)
})

it('opens above the touch row when the keyboard leaves too little space below its caret handle', async () => {
  const viewport = Object.assign(new EventTarget(), { offsetLeft: 0, offsetTop: 0, width: 360, height: 825 })
  vi.stubGlobal('visualViewport', viewport)
  const { cells, actions, menu } = await mount()
  await pointer(cells[0], 'pointerdown', 'touch')
  await pointer(cells[0], 'pointerup', 'touch')
  actions()!.getBoundingClientRect = () => new DOMRect(308, 340, 36, 36)
  await pointer(actions()!, 'click', 'touch')
  const popup = menu() as HTMLElement
  expect(parseFloat(popup.style.top)).toBeGreaterThan(376)
  // The keyboard can appear after the user has already tapped the ellipsis.
  viewport.height = 470
  await act(async () => { viewport.dispatchEvent(new Event('resize')) })
  expect(popup.style.transform).toBe('translateY(-100%)')
  expect(parseFloat(popup.style.top)).toBeLessThan(340)
  expect(parseFloat(popup.style.maxHeight)).toBeLessThan(parseFloat(popup.style.top))
})

it('clips offscreen text highlights and reveals them only in the table scrollport', async () => {
  const { host, editor } = await mount()
  const scroll = host.querySelector<HTMLElement>('.sk-table-scroll')!
  scroll.getBoundingClientRect = () => new DOMRect(10, 20, 200, 320)
  const before = globalThis.Range.prototype.getClientRects
  globalThis.Range.prototype.getClientRects = () => [new DOMRect(380 - scroll.scrollLeft, 40, 45, 16)] as unknown as DOMRectList
  try {
    const range = Editor.range(editor, [0, 0, 0, 0])
    expect(visibleTextRangeRects(editor, range)).toEqual([])
    scroll.scrollLeft = 180
    expect(visibleTextRangeRects(editor, range)[0].width).toBe(10)
    revealTableTextRange(editor, range)
    expect(scroll.scrollLeft).toBeGreaterThan(215)
    expect(visibleTextRangeRects(editor, range)[0].width).toBe(45)
    expect(host.scrollLeft).toBe(0)
    const offset = scroll.scrollLeft
    revealTableTextRange(editor, range)
    expect(scroll.scrollLeft).toBe(offset)
  } finally {
    if (before) globalThis.Range.prototype.getClientRects = before
    else Reflect.deleteProperty(globalThis.Range.prototype, 'getClientRects')
  }
})
