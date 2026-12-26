# @smartdoca/slate

[中文](README.zh-CN.md)

Embeddable collaborative rich text editor for React, built with Slate. The package owns the document canvas, selection, and block behavior. The host owns the toolbar, identity, assets, permissions, and network.

Licensed under [MIT](LICENSE).

## Install

```sh
npm install @smartdoca/slate react react-dom slate slate-dom slate-history slate-react
```

`katex` is an optional peer. Import the stylesheet once:

```tsx
import { RichTextEditor } from "@smartdoca/slate";
import "@smartdoca/slate/style.css";

export function Editor() {
  return <RichTextEditor ariaLabel="Document" onChange={(value) => console.log(value)} />;
}
```

## Props

`RichTextEditor` accepts `RichTextEditorProps`.

| Prop | Type | Role |
|---|---|---|
| `selectionActions` | `EditorSelectionActions` | Extra text actions in the formatting bar or a standalone compact or read-only menu. |
| `insertMenu` | `readonly BlockType[]` | Limits slash and block insert menus. Omitted means every block. It does not restrict the schema or clipboard. |
| `ariaLabel` | `string` | Accessible name of the editable surface. |
| `firstLineTitle` | `boolean` | Keeps the first block as a title. Enter then creates a paragraph. |
| `headingFolding` | `boolean` | Enables heading folds in the live editor. Leave it disabled to show all content in an export or presentation. |
| `titlePlaceholder`, `bodyPlaceholder`, `placeholder` | `string` | Empty-state copy. |
| `initialValue` | `EditorValue` | Value used when the editor mounts. |
| `value` | `EditorValue` | Controlled value. |
| `onChange` | `(value) => void` | Local document changes. |
| `colorMode` | `"light" \| "dark"` | Display appearance. Defaults to light. |
| `mode` | `EditorMode` | `readonly` stops editing. |
| `autoFocus` | `boolean` | Focus the surface on mount. |
| `className` | `string` | Class on the editor root. |
| `largeDocumentThreshold` | `number \| false` | Enables rendering isolation after this many top-level blocks. `false` disables it. |
| `collaboration` | `CollaborationAdapter` | Host bridge for local operations, remote updates, and presence. |
| `resources` | `ResourceConfig` | Host upload and URL resolution. |
| `onAttachmentPreview` | `(attachment: AttachmentElement) => void` | Host-owned attachment preview with a stable path and metadata. Select first, click again to preview; readonly previews on the first click. |
| `onMediaPreview` | `(event: MediaPreviewEvent) => void` | Host-owned image/flowchart/mind-map gallery. Includes native block IDs, document order, metadata and lazy authorized/projection URLs. See [media preview](docs/MEDIA_PREVIEW.md). |
| `comments` | `EditorComments` | Host-owned comment UI. |
| `formulaRenderer` | `FormulaRenderer` | Renders formula blocks. |
| `locale` | `string` | `zh`, `en`, `zh-Hant`, `ja`, `fr`, `ko`, `es`, `ru`. Omitted uses Simplified Chinese. Unknown codes use English. |
| `messages` | `Record<string, string>` | Replaces individual dictionary keys. |
| `language` | `EditorLanguagePack` | Replaces the catalog selected by `locale`. |
| `onOutlineChange` | `(headings) => void` | Heading outline updates. |
| `onReady` | `(handle) => void` | Receives `RichTextEditorHandle` once. |
| `onUploadStateChange` | `(states) => void` | Resource upload progress. |
| `plugins` | `EditorPlugin[]` | Slate element, leaf, inline, and void extensions. |

Changing these props must not remount the editor or create a new document.

## Text selection and touch tables

Set `compact` to show only the supplied actions. Read-only mode supports native text selections. The editor waits for selection gestures to end, positions the menu and keeps the selection. Supply a `bottomBoundary` callback returning the host dock to avoid covering it. On narrow screens combine compact actions with `data-compact-editor` on an ancestor.

The render callback receives `range`, `text`, `match`, `readOnly` and `compact`. After confirmation, pass a non-null `match` to `handle.replace(match, replacement)`. It identifies the exact occurrence, even when text overlaps another occurrence. Cross-block, code and atomic selections have no replacement target. A read-only editor or a content revision rejects replacement with `false`. Ask for a new selection if the document changed.

On touch screens, long-press a word to select it or tap a cell and use the ellipsis for cell actions. Wide tables scroll locally. Mouse users retain right-click and drag selection.

```tsx
<RichTextEditor
  selectionActions={{
    compact: true,
    render: ({ text }) => (
      <button type="button" onClick={() => navigator.clipboard.writeText(text)}>Copy</button>
    ),
  }}
/>
```

## Heading sections and code selection

Body headings can carry a list marker, to-do checkbox, or quote. After starting a heading with a Markdown shortcut such as `##` and Space, type `1.`, `-`, `[ ]`, or `>` and Space to apply the respective formatting. `1.` continues numbering from the previous numbered peer heading in the same section. Type a number above one to set a start explicitly.

In a table, Ctrl+A or Cmd+A selects the content of the current cell. The cell toolbar appears after a rectangular selection ends. Drag a row or column boundary to preview a size and release to commit it once. Select an image, attachment, flowchart or mind map to copy it alone or drag it to another cell or paragraph. In collaborative editing, the first IME commit in a restored blank cell participates in local undo and redo.

With `headingFolding` enabled, the chevron appears to the left of a body heading on hover or keyboard focus. It is visible on touch devices. The toggle folds the blocks before the next heading of the same or higher level. The first-line document title stays outside the sections.

Edit-mode clicks set the heading's string `foldState` to `collapsed` or `expanded`. A heading without the property opens expanded. The existing `slate-kit` schema 3 adapter shares this ordinary Slate node change. Readonly toggles and `revealBlock(id)`, `scrollToBlock(id)`, and find reveal change the mounted view. An incoming change to that heading's stored state supersedes a local override.

A host can call `getCodeSelection()` for the focused code block's native input range. `getCodeRangeRects()` measures a visible selection, and `revealCodeRange()` opens folds and scrolls the code input for navigation. For collaborative comments, use `YjsDocument.createCodeCommentAnchor(selection)` and `resolveTextCommentAnchor(anchor)` from the `/yjs` entry point. The host owns comment permissions, submission, and display.

## Collaboration

Pass `collaboration` instead of opening a second socket or autosave path.

- `onLocalChange` receives local Slate operations. Translate those into the host Yjs transaction.
- Apply remote updates through `subscribe` or `subscribeOperations`. Do not echo them back through `onLocalChange`.
- `mode="readonly"` does not publish edits.
- `collaboration.presence` publishes the selection for this browser tab. The host assigns session id, name, and color. Two tabs of the same account are two sessions.
- Comment anchors are stored by the host. They are not presence coordinates.

Other entry points:

| Import | Use |
|---|---|
| `@smartdoca/slate/yjs` | Yjs document helpers for the rich-text codec. |
| `@smartdoca/slate/conversion` | Import and export. See [DOCX formatting and limits](docs/DOCX_CONVERSION.md). |
| `@smartdoca/slate/headless` | Read and create a document without mounting React. |
| `@smartdoca/slate/codec` | Codec and schema identifiers. |
| `@smartdoca/slate/katex` | Formula rendering. |
| `@smartdoca/slate/languages` | Syntax highlighting languages. |

## Mermaid charts

Insert a blank Mermaid chart from the add menu, slash menu or `commands.insertMermaid()`. The view switch floats above the content's right edge on hover or keyboard focus. It stays visible on touch screens. The `code` field stores the source and uses the same collaborative text path as code blocks.

In edit mode, click the diagram to select it and click again to open the image viewer. Delete removes the selected block, and the block menu offers the same action. In read-only mode, click once to open the viewer. Right-click the diagram to copy its image or download its SVG.

The three views share a height based on the diagram and the available width. The preview scales the image to its column, and long source scrolls within the source pane.

The native flowchart editor toolbar imports `flowchart LR` and `graph LR` source as an additions-only operation in the current draft. Its nodes, labels and connections remain editable with the native drawing tools.

## Integration changes in 0.4.44

Use blockOffset, slatePoint and selectionSegments for UTF-16 positions. Each registered atomic inline contributes one unit. The headless entry provides applyTextOperation, setDocumentTitle, restoreRichValue and visitMediaReferences. The editor entry provides insertAtomicInline, editAtomicInline, richPrint, paste helpers and selection geometry. Set data-compact-editor on an ancestor for narrow screens.
