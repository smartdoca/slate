import { describe, expect, it } from 'vitest'
import { createEditor, Editor, Node, Transforms } from 'slate'
import { HistoryEditor, withHistory } from 'slate-history'
import * as Y from 'yjs'
import { withRichBlocks } from './editor'
import { selectionMatch, findEditorText, replaceAllEditorText, replaceEditorMatch } from './search'
import { createYjsAdapter, YjsDocument } from './yjs'
import type { EditorValue, RichElement } from './types'

const value = (): EditorValue => [
  { type: 'paragraph', id: 'p1', children: [{ text: 'Hello ', bold: true }, { text: 'World' }, { text: ' and world' }] },
  { type: 'paragraph', id: 'p2', children: [{ text: 'before ' }, { type: 'link', id: 'atomic', url: '#/u/user-1', children: [{ text: 'Hidden User' }] }, { text: ' after' }] },
  { type: 'code-block', id: 'code', language: 'typescript', code: 'const world = "world"', children: [{ text: '' }] },
  { type: 'formula', id: 'formula', source: 'world', children: [{ text: '' }] },
]

function setup() {
  const editor = withRichBlocks(withHistory(createEditor())); editor.children = value()
  const baseVoid = editor.isVoid; editor.isVoid = element => element.type === 'link' && element.url.startsWith('#/u/') || baseVoid(element)
  return editor
}

describe('model find and replace', () => {
  it('replaces the exact reversed, overlapping selection and supports one undo', () => {
    const editor = setup()
    editor.children = [{ type: 'paragraph', id: 'repeat', children: [{ text: '哈哈哈哈' }] }]
    const range = { anchor: { path: [0, 0], offset: 3 }, focus: { path: [0, 0], offset: 1 } }
    expect(findEditorText(editor, '哈哈').map(m => m.start)).toEqual([0, 2])
    const match = selectionMatch(editor, range)!
    expect(match).toMatchObject({ start: 1, end: 3, text: '哈哈', blockId: 'repeat' })
    range.focus.offset = 0
    expect(replaceEditorMatch(editor, match, 'x', () => false)).toBe(false)
    expect(replaceEditorMatch(editor, match, 'x')).toBe(true)
    expect(Node.string(editor)).toBe('哈x哈')
    HistoryEditor.undo(editor)
    expect(Node.string(editor)).toBe('哈哈哈哈')
    expect(replaceEditorMatch(editor, match, 'stale')).toBe(false)
  })

  it('rejects collapsed, missing, outside, cross-block and atomic ranges', () => {
    const editor = setup()
    const anchor = { path: [0, 0], offset: 1 }
    for (const focus of [anchor, { path: [8, 0], offset: 0 }, { path: [0, 0], offset: 50 }, { path: [1, 0], offset: 2 }]) {
      expect(selectionMatch(editor, { anchor, focus })).toBeNull()
    }
    expect(selectionMatch(editor, Editor.range(editor, [1]))).toBeNull()
    expect(selectionMatch(editor, Editor.range(editor, [1, 1]))).toBeNull()
    expect(selectionMatch(editor, Editor.range(editor, [2]))).toBeNull()
  })

  it('recognizes a selection in a table cell and keeps its paragraph ID', () => {
    const editor = setup()
    editor.children = [{ type: 'table', id: 't', children: [{ type: 'table-row', id: 'r', children: [
      { type: 'table-cell', id: 'c', children: [{ type: 'paragraph', id: 'p', children: [{ text: 'cell' }] }] },
    ] }] }] as EditorValue
    const range = Editor.range(editor, [0, 0, 0, 0])
    const match = selectionMatch(editor, range)!
    expect(match).toMatchObject({ blockId: 'p', start: 0, end: 4, text: 'cell' })
    expect(replaceEditorMatch(editor, match, 'changed')).toBe(true)
    expect(Node.string(editor)).toBe('changed')
  })

  it('finds literal text across formatted leaves and code while excluding atomic content', () => {
    const editor = setup(); const matches = findEditorText(editor, 'world')
    expect(matches.map(match => [match.blockId, match.kind, match.text])).toEqual([
      ['p1', 'text', 'World'], ['p1', 'text', 'world'], ['code', 'code', 'world'], ['code', 'code', 'world'],
    ])
    expect(findEditorText(editor, 'Hello World')).toHaveLength(1)
    expect(findEditorText(editor, 'Hidden User')).toHaveLength(0)
    expect(findEditorText(editor, 'World', { caseSensitive: true }).map(match => match.blockId)).toEqual(['p1'])
    expect(findEditorText(editor, 'world', { includeCode: false })).toHaveLength(2)
    editor.children = [{ type: 'paragraph', id: 'links', children: [{ text: 'see ' }, { type: 'link', id: 'external', url: 'https://example.com', children: [{ text: 'World' }] }] }]
    expect(findEditorText(editor, 'world')).toHaveLength(1)
  })

  it('invalidates stale matches and guards readonly replacement', () => {
    const editor = setup(); const match = findEditorText(editor, 'Hello')[0]
    expect(replaceEditorMatch(editor, match, 'Blocked', () => false)).toBe(false)
    Transforms.insertText(editor, '!', { at: { path: [0, 0], offset: 0 } })
    expect(replaceEditorMatch(editor, match, 'Stale')).toBe(false)
    expect(Node.string(editor.children[0])).toBe('!Hello World and world')
  })

  it('replaces text and code in one undo batch', () => {
    const editor = setup(); const beforeText = Node.string(editor.children[0]); const beforeCode = (editor.children[2] as RichElement & { code: string }).code
    expect(replaceAllEditorText(editor, 'world', 'planet')).toBe(4)
    expect(Node.string(editor.children[0])).toBe('Hello planet and planet')
    expect((editor.children[2] as RichElement & { code: string }).code).toBe('const planet = "planet"')
    expect(editor.history.undos).toHaveLength(1)
    HistoryEditor.undo(editor)
    expect(Node.string(editor.children[0])).toBe(beforeText); expect((editor.children[2] as RichElement & { code: string }).code).toBe(beforeCode)
  })

  it('synchronizes only the selected overlapping occurrence and undoes it across Yjs replicas', async () => {
    const local = new YjsDocument(new Y.Doc())
    const peer = new YjsDocument(new Y.Doc())
    local.initialize([{ type: 'paragraph', id: 'repeat', children: [{ text: 'aaaa' }] }])
    const sync = () => Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(local.doc))
    sync()
    const editor = withRichBlocks(withHistory(createEditor()))
    const adapter = createYjsAdapter(local)
    const disconnect = adapter.connect!(editor) as () => void
    try {
      await Promise.resolve()
      editor.operations.length = 0
      const match = selectionMatch(editor, { anchor: { path: [0, 0], offset: 1 }, focus: { path: [0, 0], offset: 3 } })!
      expect(replaceEditorMatch(editor, match, 'X')).toBe(true)
      adapter.onLocalChange!(editor.children, editor.operations)
      sync()
      expect(Node.string(peer.getValue()[0])).toBe('aXa')
      expect(peer.getValue()).toEqual(local.getValue())
      local.undo()
      sync()
      expect(Node.string(peer.getValue()[0])).toBe('aaaa')
      expect(peer.getValue()).toEqual(local.getValue())
    } finally {
      disconnect()
      local.destroy()
      peer.destroy()
      local.doc.destroy()
      peer.doc.destroy()
    }
  })

  it('publishes replacement as local Yjs content and converges with another replica', async () => {
    const a = new YjsDocument(new Y.Doc()); a.initialize(value())
    const b = new YjsDocument(new Y.Doc()); Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc))
    const before = a.getValue()
    const editor = withRichBlocks(withHistory(createEditor())); const adapter = createYjsAdapter(a); const disconnect = adapter.connect!(editor) as () => void
    await Promise.resolve(); editor.operations.length = 0
    expect(replaceAllEditorText(editor, 'world', 'planet')).toBe(4)
    adapter.onLocalChange!(editor.children, editor.operations)
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc)); Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc))
    expect(b.getValue()).toEqual(a.getValue()); expect(JSON.stringify(b.getValue())).toContain('planet')
    a.undo(); Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc)); expect(a.getValue()).toEqual(before); expect(b.getValue()).toEqual(before)
    disconnect(); a.destroy(); b.destroy(); a.doc.destroy(); b.doc.destroy()
  })
})
