import { Editor, Element, Range, Transforms } from 'slate'
import { HistoryEditor } from 'slate-history'
import { ReactEditor } from 'slate-react'
import { createId } from './data'
import { createMermaidBlock } from './mermaidBlock'
import { createColumnsBlock, executeColumnsCommand } from './columns'
import { createTable } from './table'
import { executeTableCommand, collaborationHistory } from './slateCommands'
import { clearSelectionFormatting, insertBlock, insertLink, isBlockActive, isLinkActive, isMarkActive, toggleBlock, toggleMark, unwrapLink } from './editor'
import type { EditorCommands, EditorQuery, EditorSelectionState, ResourceKind, RichEditor, RichElement, RichText } from './types'
import { fileResourceKind } from './media'

export function createTableBlock(rows: number, columns: number): Extract<RichElement, { type: 'table' }> {
  return createTable(Math.floor(rows), Math.floor(columns), createId, true)
}

export function createEditorCommands(editor: RichEditor, upload?: (kind: ResourceKind, file: File, insert: (node: RichElement) => void) => Promise<void>, canEdit: () => boolean = () => true, cancelUpload?: (blockId: string) => boolean): EditorCommands {
  const insert = (node: RichElement) => insertBlock(editor, node)
  const commands: EditorCommands = {
    alignParagraph: align => Transforms.setNodes(editor, {align}, {
      match: n => Element.isElement(n) && Editor.isBlock(editor,n), mode: 'lowest'
    }),
    focus: () => ReactEditor.focus(editor),
    blur: () => ReactEditor.blur(editor),
    undo: () => HistoryEditor.undo(editor),
    redo: () => HistoryEditor.redo(editor),
    toggleMark: (mark, value = true) => toggleMark(editor, mark, value),
    setFontFamily: family => { if (family?.trim()) Editor.addMark(editor, 'fontFamily', family.trim()); else Editor.removeMark(editor, 'fontFamily') },
    toggleBlock: type => toggleBlock(editor, type),
    clearFormatting: () => clearSelectionFormatting(editor),
    insertLink: (url, label) => insertLink(editor, url, label),
    insertInline: (element, at) => {
      if (!editor.isInline(element)) throw new Error(`Element ${element.type} is not registered as inline`)
      Editor.withoutNormalizing(editor, () => {
        if (at) Transforms.select(editor, at)
        if (editor.selection && Range.isExpanded(editor.selection)) Transforms.delete(editor, { at: editor.selection })
        Transforms.insertNodes(editor, element)
      })
    },
    removeLink: () => unwrapLink(editor),
    insertBlock: insert,
    columns: command => executeColumnsCommand(editor, command),
    insertColumns: count => insert(createColumnsBlock(count)),
    insertTable: (rows, columns) => insert(createTable(Math.floor(rows), Math.floor(columns), createId)),
    table: command => executeTableCommand(editor, command),
    insertImage: resource => insert({ type: 'image', id: createId(), width: 640, ...resource, children: [{ text: '' }] }),
    insertMermaid: code => insert(createMermaidBlock(code)),
    insertFormula: (source = '') => insert({ type: 'formula', id: createId(), source, children: [{ text: '' }] }),
    insertVideo: resource => insert({ type: 'video', id: createId(), width: 640, ...resource, children: [{ text: '' }] }),
    insertAttachment: resource => insert({ type: 'attachment', id: createId(), ...resource, children: [{ text: '' }] }),
    uploadImage: file => upload ? upload('image', file, insert) : Promise.reject(new Error('resources.uploadImage is not configured')),
    uploadMedia: file => upload ? upload(fileResourceKind(file), file, insert) : Promise.reject(new Error('Resource upload is not configured')),
    uploadAttachment: file => upload ? upload('attachment', file, insert) : Promise.reject(new Error('resources.uploadAttachment is not configured')),
    cancelUpload: blockId => cancelUpload?.(blockId) ?? false,
    selectAll: () => { if (editor.children.length) Transforms.select(editor, { anchor: Editor.start(editor, []), focus: Editor.end(editor, []) }) },
  }
  return new Proxy(commands, { get(target, key: keyof EditorCommands) {
    const action = target[key]
    if (typeof action !== 'function') return action
    return (...args: unknown[]) => {
      if (!['focus', 'blur', 'selectAll', 'cancelUpload'].includes(key) && !canEdit()) {
        if (key === 'uploadImage' || key === 'uploadMedia' || key === 'uploadAttachment') return Promise.reject(new Error('Editor is readonly'))
        return
      }
      return Reflect.apply(action, target, args)
    }
  } })
}

export function createEditorQuery(editor: RichEditor): EditorQuery {
  return {
    isMarkActive: mark => isMarkActive(editor, mark),
    isAlignmentActive: align => !!editor.selection && !Editor.nodes(editor, {
      match: n => Element.isElement(n) && 'align' in n && n.align === align, mode:'lowest'
    }).next().done,
    isBlockActive: type => isBlockActive(editor, type),
    isLinkActive: () => isLinkActive(editor),
    canUndo: () => collaborationHistory.get(editor)?.canUndo() ?? editor.history.undos.length > 0,
    canRedo: () => collaborationHistory.get(editor)?.canRedo() ?? editor.history.redos.length > 0,
    getSelection: (): EditorSelectionState | null => {
      if (!editor.selection) return null
      const block = Editor.above(editor, { at: editor.selection, match: node => Element.isElement(node) })
      return { marks: (Editor.marks(editor) || {}) as Partial<Omit<RichText, 'text'>>, blockType: block && Element.isElement(block[0]) ? block[0].type : undefined, collapsed: Range.isCollapsed(editor.selection) }
    },
  }
}


/** Insert a registered atomic inline and leave the caret on its text side. */
export function insertAtomicInline(editor:RichEditor, node:import('./types').CustomElement, at?:Range, after='') {
  if (!editor.isInline(node) || !editor.isVoid(node)) throw Error('Unregistered atomic inline')
  HistoryEditor.withNewBatch(editor, () => {
    createEditorCommands(editor).insertInline(node,at)
    Transforms.move(editor)
    if (after) editor.insertText(after)
  })
}
export function editAtomicInline(editor:RichEditor,path:number[],patch:Record<string,unknown>|null) {
  const [node] = Editor.node(editor,path)
  if (!Element.isElement(node) || !editor.isInline(node) || !editor.isVoid(node)) throw Error('Invalid inline target')
  if (patch && ['id','type','children'].some(key=>key in patch)) throw Error('Invalid inline change')
  HistoryEditor.withNewBatch(editor,()=>{
    if (patch) Transforms.setNodes(editor,patch,{at:path,voids:true})
    else Transforms.removeNodes(editor,{at:path,voids:true})
  })
}
