import { useEditorI18n } from '../i18n'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Editor, Range, Transforms } from 'slate'
import { DOMEditor } from 'slate-dom'
import { useSlate } from 'slate-react'
import { Bold, Code2, Eraser, Highlighter, Italic, Link2, Paintbrush, Palette, Strikethrough, Underline } from 'lucide-react'
import { clearSelectionFormatting, insertLink, isLinkActive, isMarkActive, unwrapLink } from '../editor'
import { createPortal } from 'react-dom'
import { selectedTextRange } from '../caret'
import { selectionMatch } from '../search'
import type { EditorSelectionActions, EditorSelectionContext, RichText } from '../types'
import { LinkPopover } from './LinkPopover'
import { useFormatPainter } from './useFormatPainter'
import { FONT_FAMILIES } from '../fonts'

const marks: Array<{ key: keyof Omit<RichText, 'text'>; icon: typeof Bold; title: string }> = [
  { key: 'bold', icon: Bold, title: "ui.bold" }, { key: 'italic', icon: Italic, title: "ui.italic" },
  { key: 'underline', icon: Underline, title: "ui.underline" }, { key: 'strikethrough', icon: Strikethrough, title: "ui.strikethrough" },
  { key: 'code', icon: Code2, title: "ui.inlineCode" },
]
const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32]
const TEXT_COLORS = ['#1f2329', '#646a73', '#3370ff', '#245bdb', '#13a870', '#d97706', '#e5484d', '#8b5cf6']
const BACKGROUND_COLORS = ['#fff1b8', '#dbeafe', '#dcfce7', '#fce7f3', '#f3e8ff', '#fee2e2', '#ffedd5', '#e5e7eb']
const cloneRange = (selection: Range): Range => ({ anchor: { path: [...selection.anchor.path], offset: selection.anchor.offset }, focus: { path: [...selection.focus.path], offset: selection.focus.offset } })

export function selectionMenuTop(top: number, bottom: number, start: number, end: number, height: number) {
  // Leave room for native text handles below the quote, or the native menu above it.
  const below = bottom + 34
  const limit = end - height - 8
  return Math.max(start + 4, Math.min(limit, below <= limit ? below : top - height - 90))
}

export function FloatingToolbar({ actions, readOnly = false }: { actions?: EditorSelectionActions; readOnly?: boolean }) {
  const compact = Boolean(actions?.compact)
  const standalone = compact || readOnly
  const hasActions = Boolean(actions)
  const boundary = actions?.bottomBoundary
  const [context, setContext] = useState<EditorSelectionContext | null>(null)
  const { t } = useEditorI18n()

  const editor = useSlate()
  const formatPainter = useFormatPainter(editor)
  const ref = useRef<HTMLDivElement>(null)
  const savedSelection = useRef<Range | null>(null)
  const tableRangeActive = useRef(false)
  // Slate throttles model updates. The last one can arrive after both
  // pointerup and the final native selectionchange.
  const refreshSelection = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (hasActions && !standalone) refreshSelection.current?.()
  }, [editor.selection, hasActions, standalone])
  const [visible, setVisible] = useState(false)
  const positionLocked = useRef(false)
  const [panel, setPanel] = useState<'font' | 'size' | 'color' | 'background' | 'link' | null>(null)
  const panelRef = useRef(panel)
  panelRef.current = panel
  useEffect(() => {
    let frame = 0
    let pointerSelecting = false
    const selectionKeys = new Set<string>()
    const update = (force = false) => {
      // Selection changes also fire during dragging and repeated keyboard selection.
      if (pointerSelecting || selectionKeys.size > 0) return setVisible(false)
      // The link field takes focus, and paste/scroll both emit selectionchange.
      // Keep that field mounted until the user closes it.
      const linkFieldOpen = panelRef.current === 'link' || Boolean(ref.current?.querySelector('.sk-link-popover input') && document.activeElement instanceof HTMLElement && ref.current.contains(document.activeElement))
      if (((!force && positionLocked.current) || linkFieldOpen) && ref.current?.classList.contains('is-visible')) {
        if (editor.selection && Range.isExpanded(editor.selection)) savedSelection.current = cloneRange(editor.selection)
        return
      }
      if (tableRangeActive.current) return setVisible(false)
      const selection = standalone ? selectedTextRange(editor, DOMEditor.toDOMNode(editor, editor)) : editor.selection
      if (!selection || Range.isCollapsed(selection) || (!standalone && !DOMEditor.isFocused(editor))) return setVisible(false)
      savedSelection.current = cloneRange(selection)
      let rect: DOMRect
      try {
        const domRange = DOMEditor.toDOMRange(editor, selection)
        const text = Editor.string(editor, selection)
        if (!text) return setVisible(false)
        const startCell = (domRange.startContainer.nodeType === Node.ELEMENT_NODE ? domRange.startContainer as Element : domRange.startContainer.parentElement)?.closest?.('td')
        const endCell = (domRange.endContainer.nodeType === Node.ELEMENT_NODE ? domRange.endContainer as Element : domRange.endContainer.parentElement)?.closest?.('td')
        if (startCell && endCell && startCell !== endCell) return setVisible(false)
        rect = domRange.getBoundingClientRect()
        if (hasActions) setContext({
          range: cloneRange(selection), text: standalone ? window.getSelection()!.toString() : text,
          readOnly, compact, match: selectionMatch(editor, selection),
        })
      }
      catch { return setVisible(false) }
      const el = ref.current
      if (!el) return
      const viewport = window.visualViewport
      const start = viewport?.offsetTop ?? 0
      const left = viewport?.offsetLeft ?? 0
      const width = viewport?.width ?? window.innerWidth
      const end = Math.min(start + (viewport?.height ?? window.innerHeight), boundary?.()?.getBoundingClientRect().top ?? Infinity)
      if (rect.bottom < start || rect.top > end || rect.right < left || rect.left > left + width) return setVisible(false)
      if (compact) {
        const height = el.offsetHeight || 50
        el.style.maxWidth = Math.max(0, width - 16) + 'px'
        el.style.left = left + width / 2 + 'px'
        el.style.top = selectionMenuTop(rect.top, rect.bottom, start, end, height) + 'px'
        return setVisible(true)
      }
      const half = el.offsetWidth / 2 || 180
      el.style.left = `${Math.max(left + half + 8, Math.min(left + width - half - 8, rect.left + rect.width / 2))}px`
      // Hosts may overlay the area above the selection with sticky chrome; place below when occluded.
      const occludedAbove = (() => {
        const probeY = rect.top - 10 - (el.offsetHeight || 40) + 8
        if (probeY < 0) return true
        try {
          const probe = document.elementFromPoint(rect.left + rect.width / 2, probeY)
          if (!probe || el.contains(probe)) return false
          return !DOMEditor.toDOMNode(editor, editor).contains(probe)
        } catch { return false }
      })()
      const placeBelow = rect.top < 68 || occludedAbove
      el.style.top = `${placeBelow ? rect.bottom + 10 : rect.top - 10}px`
      el.dataset.placement = placeBelow ? 'below' : 'above'
      setVisible(true)
    }
    const schedule = (force = false) => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => update(force)) }
    refreshSelection.current = schedule
    const updateTableRange = (event: Event) => {
      tableRangeActive.current = Boolean((event as CustomEvent<{ active?: boolean }>).detail?.active)
      if (tableRangeActive.current) setVisible(false)
      else schedule()
    }
    const selectionChanged = () => schedule()
    document.addEventListener('selectionchange', selectionChanged)
    const hideWhileSelecting = () => { cancelAnimationFrame(frame); setVisible(false) }
    const isEditorTarget = (target: EventTarget | null) => target instanceof Node && DOMEditor.toDOMNode(editor, editor).contains(target)
    const startPointerSelection = (event: PointerEvent) => {
      if (ref.current?.contains(event.target as Node)) return
      positionLocked.current = false
      setPanel(null)
      if (event.button === 0 && isEditorTarget(event.target)) {
        pointerSelecting = true
        hideWhileSelecting()
      }
    }
    const endPointerSelection = () => {
      if (!pointerSelecting) return
      pointerSelecting = false
      schedule()
    }
    const startKeyboardSelection = (event: KeyboardEvent) => {
      if (!isEditorTarget(event.target)) return
      const extendsSelection = event.shiftKey && /^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(event.key)
      const selectsAll = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a'
      if (!extendsSelection && !selectsAll) return
      selectionKeys.add(event.key.toLowerCase())
      positionLocked.current = false
      setPanel(null)
      hideWhileSelecting()
    }
    const endKeyboardSelection = (event: KeyboardEvent) => {
      // Some browsers omit keyup for keys pressed while Meta is held.
      if (['Shift', 'Control', 'Meta'].includes(event.key) && selectionKeys.size > 0) {
        selectionKeys.clear()
        schedule()
      } else if (selectionKeys.delete(event.key.toLowerCase())) schedule()
    }
    const resetSelectionGesture = () => {
      pointerSelecting = false
      selectionKeys.clear()
      hideWhileSelecting()
    }
    document.addEventListener('pointerdown', startPointerSelection, true)
    document.addEventListener('pointerup', endPointerSelection, true)
    document.addEventListener('pointercancel', endPointerSelection, true)
    document.addEventListener('keydown', startKeyboardSelection, true)
    document.addEventListener('keyup', endKeyboardSelection, true)
    window.addEventListener('blur', resetSelectionGesture)
    document.addEventListener('sk:table-range-selection', updateTableRange)
    const reposition = () => schedule(true)
    window.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', reposition)
    window.visualViewport?.addEventListener('resize', reposition)
    window.visualViewport?.addEventListener('scroll', reposition)
    // An extension can change size after the toolbar is first measured.
    const observer = hasActions ? new ResizeObserver(reposition) : null
    if (ref.current) observer?.observe(ref.current)
    const dock = boundary?.()
    if (dock) observer?.observe(dock)
    schedule()
    return () => {
      refreshSelection.current = null
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', selectionChanged)
      document.removeEventListener('pointerdown', startPointerSelection, true)
      document.removeEventListener('pointerup', endPointerSelection, true)
      document.removeEventListener('pointercancel', endPointerSelection, true)
      document.removeEventListener('keydown', startKeyboardSelection, true)
      document.removeEventListener('keyup', endKeyboardSelection, true)
      window.removeEventListener('blur', resetSelectionGesture)
      document.removeEventListener('sk:table-range-selection', updateTableRange)
      window.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
      window.visualViewport?.removeEventListener('resize', reposition)
      window.visualViewport?.removeEventListener('scroll', reposition)
      observer?.disconnect()
    }
  }, [editor, compact, standalone, hasActions, readOnly, boundary])
  const keepSelection = (event: ReactMouseEvent) => { positionLocked.current = true; if (!(event.target as HTMLElement).closest('input')) event.preventDefault() }
  const restoreSelection = () => {
    if (editor.selection && Range.isExpanded(editor.selection)) {
      savedSelection.current = cloneRange(editor.selection)
      return
    }
    const saved = savedSelection.current
    if (saved) Transforms.select(editor, saved)
  }
  const rememberSelection = () => { if (editor.selection && Range.isExpanded(editor.selection)) savedSelection.current = cloneRange(editor.selection) }
  const applyMark = (key: keyof Omit<RichText, 'text'>, value?: string | number | boolean) => {
    restoreSelection()
    if (value === undefined) Editor.removeMark(editor, key)
    else Editor.addMark(editor, key, value)
    rememberSelection()
    setPanel(null)
  }
  const toggleSavedMark = (key: keyof Omit<RichText, 'text'>) => { restoreSelection(); if (isMarkActive(editor, key)) Editor.removeMark(editor, key); else Editor.addMark(editor, key, true); rememberSelection(); setPanel(null) }
  const applyLink = (url: string) => { restoreSelection(); insertLink(editor, url); positionLocked.current = false; DOMEditor.focus(editor); setPanel(null); setVisible(false) }
  const linkActive = isLinkActive(editor)
  const activeMarks = (Editor.marks(editor) || {}) as Partial<RichText>
  const extension = visible && context && actions?.render(context)
  if (standalone && typeof document === 'undefined') return null
  // Cancel focus on mousedown only. Cancelling pointerdown also drops WebKit's tap click.
  if (standalone) return createPortal(
    <div ref={ref} className={`sk-selection-actions${compact ? ' is-compact' : ''}`} hidden={!extension}
      onMouseDown={event => event.preventDefault()}>
      {extension}
    </div>, document.body,
  )
  return <div ref={ref} className={`sk-floating ${visible ? 'is-visible' : ''}`} onMouseDown={keepSelection}>
    <div className="sk-mark-dropdown"><button className="sk-font-family-button" aria-label={t('font.family')} aria-expanded={panel === 'font'} onClick={() => setPanel(panel === 'font' ? null : 'font')}>{t(FONT_FAMILIES.find(font => font.value === (activeMarks.fontFamily || ''))?.key || 'font.custom')}</button>{panel === 'font' && <div className="sk-mark-popover sk-font-family-popover">{FONT_FAMILIES.map(font => <button key={font.key} style={{ fontFamily: font.value || undefined }} className={(activeMarks.fontFamily || '') === font.value ? 'is-active' : ''} onMouseDown={event => { event.preventDefault(); applyMark('fontFamily', font.value || undefined) }}>{t(font.key)}</button>)}</div>}</div>
    {marks.map(({ key, icon: Icon, title }) => <button key={key} data-tooltip={t(title)} aria-label={t(title)} className={isMarkActive(editor, key) ? 'is-active' : ''} title={t(title)} onClick={() => toggleSavedMark(key)}><Icon size={16} /></button>)}
    <span className="sk-separator" />
    <div className="sk-mark-dropdown"><button data-tooltip={linkActive ? t("ui.removeLink") : t("ui.addLink")} aria-label={linkActive ? t("ui.removeLink") : t("ui.addLink")} className={panel === 'link' || linkActive ? 'is-active' : ''} title={linkActive ? t("ui.removeLink") : t("ui.addLink")} onClick={() => { if (linkActive) { restoreSelection(); unwrapLink(editor); rememberSelection(); setPanel(null) } else { positionLocked.current = true; setPanel(panel === 'link' ? null : 'link') } }}><Link2 size={16} /></button>{panel === 'link' && <LinkPopover onSubmit={applyLink} onClose={() => setPanel(null)} onInputFocus={() => { positionLocked.current = true; DOMEditor.blur(editor) }} />}</div>
    <div className="sk-mark-dropdown"><button data-tooltip={t("ui.fontSize")} aria-label={t("ui.fontSize")} className={panel === 'size' ? 'is-active sk-font-size-button' : 'sk-font-size-button'} title={t("ui.fontSize")} onClick={() => setPanel(panel === 'size' ? null : 'size')}>{activeMarks.fontSize || 16}</button>{panel === 'size' && <div className="sk-mark-popover sk-font-size-popover">{FONT_SIZES.map(size => <button title={t("ui.setFontSizeToValuePx", { 0: size })} className={activeMarks.fontSize === size ? 'is-active' : ''} key={size} onMouseDown={event => { event.preventDefault(); applyMark('fontSize', size) }}>{size}px</button>)}</div>}</div>
    <div className="sk-mark-dropdown"><button data-tooltip={t("ui.textColor")} aria-label={t("ui.textColor")} className={panel === 'color' ? 'is-active sk-mark-color-button' : 'sk-mark-color-button'} title={t("ui.textColor")} style={{ '--mark-color': activeMarks.color || '#1f2329' } as React.CSSProperties} onClick={() => setPanel(panel === 'color' ? null : 'color')}><Palette size={16} /></button>{panel === 'color' && <div className="sk-mark-popover sk-mark-color-popover"><button className="sk-mark-clear" onMouseDown={event => { event.preventDefault(); applyMark('color') }}>{t("ui.defaultColor")}</button><div>{TEXT_COLORS.map(color => <button title={t("text.colorValue", { 0: color })} className={activeMarks.color === color ? 'is-active' : ''} aria-label={t("text.colorValue", { 0: color })} key={color} style={{ background: color }} onMouseDown={event => { event.preventDefault(); applyMark('color', color) }} />)}</div></div>}</div>
    <div className="sk-mark-dropdown"><button data-tooltip={t("ui.highlightColor")} aria-label={t("ui.highlightColor")} className={panel === 'background' ? 'is-active sk-mark-color-button' : 'sk-mark-color-button'} title={t("ui.highlightColor")} style={{ '--mark-color': activeMarks.backgroundColor || '#fff1b8' } as React.CSSProperties} onClick={() => setPanel(panel === 'background' ? null : 'background')}><Highlighter size={16} /></button>{panel === 'background' && <div className="sk-mark-popover sk-mark-color-popover"><button className="sk-mark-clear" onMouseDown={event => { event.preventDefault(); applyMark('backgroundColor') }}>{t("ui.clearHighlight")}</button><div>{BACKGROUND_COLORS.map(color => <button title={t("text.backgroundValue", { 0: color })} className={activeMarks.backgroundColor === color ? 'is-active' : ''} aria-label={t("text.backgroundValue", { 0: color })} key={color} style={{ background: color }} onMouseDown={event => { event.preventDefault(); applyMark('backgroundColor', color) }} />)}</div></div>}</div>
    <button data-tooltip={formatPainter.active ? t("ui.formatPainterEnabledSelectTargetText") : t("ui.formatPainter")} aria-label={t("ui.formatPainter")} className={formatPainter.active ? 'is-active' : ''} title={formatPainter.active ? t("ui.formatPainterEnabledSelectTargetText") : t("ui.formatPainter")} onClick={() => { restoreSelection(); formatPainter.active ? formatPainter.cancel() : formatPainter.arm(); positionLocked.current = false; setVisible(false) }}><Paintbrush size={16} /></button>
    <button data-tooltip={t("ui.clearSelectedFormatting")} aria-label={t("ui.clearFormatting")} title={t("ui.clearSelectedFormatting")} onClick={() => { restoreSelection(); clearSelectionFormatting(editor); rememberSelection(); setPanel(null) }}><Eraser size={16} /></button>
    {extension}
  </div>
}
