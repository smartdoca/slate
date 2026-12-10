import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Transforms } from 'slate'
import { DOMEditor } from 'slate-dom'
import { useReadOnly, useSlateStatic } from 'slate-react'
import { Check, Copy } from 'lucide-react'
import Prism from 'prismjs'
import { highlightCode } from '../codeHighlight'
import { isNativeTextBoundaryBackspace } from '../editor'
import { useEditorI18n } from '../i18n'

type Selection = {
  start: number
  end: number
  direction: 'forward' | 'backward' | 'none'
  scrollLeft: number
  scrollTop: number
}

export function CodeSourcePane({ source, language, onChange, toolbar }: {
  source: string
  language: string
  onChange(code: string): void
  toolbar?: ReactNode
}) {
  const { t } = useEditorI18n()
  const editor = useSlateStatic()
  const readOnly = useReadOnly()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const highlightRef = useRef<HTMLPreElement>(null)
  const pendingSelection = useRef<Selection | null>(null)
  const [code, setCode] = useState(source)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const prismLanguage = language === 'html' ? 'markup' : language === 'plaintext' ? 'plain' : language
  const highlighted = useMemo(() => highlightCode(code, Prism.languages[prismLanguage] || Prism.languages.plain), [code, prismLanguage])

  useLayoutEffect(() => {
    const textarea = textareaRef.current
    // Keep the native beforeinput event inside the embedded source editor.
    const isolate = (event: Event) => event.stopPropagation()
    textarea?.addEventListener('beforeinput', isolate)
    return () => textarea?.removeEventListener('beforeinput', isolate)
  }, [])

  useEffect(() => {
    if (copyState === 'idle') return
    const timeout = window.setTimeout(() => setCopyState('idle'), 2000)
    return () => window.clearTimeout(timeout)
  }, [copyState])

  const resize = () => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.max(58, textarea.scrollHeight)}px`
  }
  useLayoutEffect(() => { setCode(source) }, [source])
  useLayoutEffect(() => {
    resize()
    const textarea = textareaRef.current
    const selection = pendingSelection.current
    if (!textarea || !selection) return
    if (document.activeElement === textarea) {
      textarea.setSelectionRange(Math.min(selection.start, code.length), Math.min(selection.end, code.length), selection.direction)
      textarea.scrollLeft = selection.scrollLeft
      textarea.scrollTop = selection.scrollTop
    }
    pendingSelection.current = null
  }, [code])

  const updateCode = (value: string, selection: Selection) => {
    if (readOnly) return
    pendingSelection.current = selection
    setCode(value)
    onChange(value)
    requestAnimationFrame(resize)
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation()
    const target = event.currentTarget
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (isNativeTextBoundaryBackspace(event.key, target.selectionStart, target.selectionEnd)) {
      event.preventDefault()
      return
    }
    if (event.key !== 'Tab' || readOnly) return
    event.preventDefault()
    const start = target.selectionStart
    const end = target.selectionEnd
    const next = `${code.slice(0, start)}  ${code.slice(end)}`
    updateCode(next, { start: start + 2, end: start + 2, direction: 'none', scrollLeft: target.scrollLeft, scrollTop: target.scrollTop })
  }
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }
  const copyLabel = t(copyState === 'copied' ? 'code.copied' : copyState === 'failed' ? 'code.copyFailed' : 'code.copy')

  return <div className="sk-code" contentEditable={false}
    onFocus={event => {
      event.stopPropagation()
      DOMEditor.blur(editor)
      if (editor.selection) Transforms.deselect(editor)
    }}
    onMouseDown={event => event.stopPropagation()}
    onBeforeInput={event => event.stopPropagation()}
    onPointerDown={event => event.stopPropagation()}
    onPointerUp={event => event.stopPropagation()}
    onContextMenu={event => event.stopPropagation()}
  >
    <div className="sk-code-toolbar">
      <span /><span /><span />
      <div className="sk-code-actions">
        {toolbar}
        <button type="button" className={`sk-code-copy is-${copyState}`} aria-label={copyLabel} title={copyLabel} onClick={() => void copyCode()}>
          {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
          <span className="sk-code-copy-status" aria-live="polite">{copyLabel}</span>
        </button>
      </div>
    </div>
    <div className="sk-code-body">
      <pre ref={highlightRef} className={`sk-code-highlight language-${prismLanguage}`} aria-hidden="true"><code dangerouslySetInnerHTML={{ __html: highlighted || ' ' }} /></pre>
      <textarea ref={textareaRef} className="sk-code-editor" readOnly={readOnly} aria-label={t('code.languageLabel', { 0: language })}
        value={code} rows={1} wrap="off" spellCheck={false}
        onCompositionStart={event => event.stopPropagation()}
        onCompositionEnd={event => event.stopPropagation()}
        onKeyDown={handleKeyDown}
        onChange={event => {
          const target = event.currentTarget
          updateCode(target.value, {
            start: target.selectionStart, end: target.selectionEnd, direction: target.selectionDirection,
            scrollLeft: target.scrollLeft, scrollTop: target.scrollTop,
          })
        }}
        onScroll={event => {
          if (highlightRef.current) highlightRef.current.style.transform = `translateX(${-event.currentTarget.scrollLeft}px)`
        }}
      />
    </div>
  </div>
}
