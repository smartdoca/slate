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

function resizeCodeInput(input: HTMLTextAreaElement, highlight: HTMLPreElement | null) {
  if (!highlight?.offsetHeight) return
  // The highlight includes the native input's line height and padding.
  // Measure it without collapsing a focused textarea inside the scroll container.
  const scrollbarHeight = input.offsetHeight - input.clientHeight
  const height = `${highlight.offsetHeight + scrollbarHeight}px`
  if (input.style.height !== height) input.style.height = height
}

export function CodeSourcePane({ source, language, onChange, toolbar, presentation = 'highlighted' }: {
  source: string
  language: string
  onChange(code: string): void
  toolbar?: ReactNode
  presentation?: 'highlighted' | 'plain'
}) {
  const { t } = useEditorI18n()
  const editor = useSlateStatic()
  const readOnly = useReadOnly()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const mirrorRef = useRef<HTMLPreElement>(null)
  const lineNumbersRef = useRef<HTMLPreElement>(null)
  const pendingSelection = useRef<Selection | null>(null)
  const [code, setCode] = useState(source)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const plain = presentation === 'plain'
  const prismLanguage = language === 'html' ? 'markup' : language === 'plaintext' ? 'plain' : language
  const displayedCode = code.replace(/\r\n?/g, '\n')
  const highlighted = useMemo(() => plain ? '' : highlightCode(displayedCode, Prism.languages[prismLanguage] || Prism.languages.plain), [displayedCode, plain, prismLanguage])
  const lineCount = plain ? displayedCode.split('\n').length : 0
  const lineNumbers = useMemo(() => Array.from({ length: lineCount }, (_, index) => index + 1).join('\n'), [lineCount])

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

  const syncScroll = (input: HTMLTextAreaElement) => {
    if (mirrorRef.current) mirrorRef.current.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`
    if (lineNumbersRef.current) lineNumbersRef.current.style.transform = `translateY(${-input.scrollTop}px)`
  }
  useLayoutEffect(() => {
    const textarea = textareaRef.current
    const highlight = mirrorRef.current
    if (plain || !textarea || !highlight || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => resizeCodeInput(textarea, highlight))
    observer.observe(textarea)
    return () => observer.disconnect()
  }, [plain])
  useLayoutEffect(() => { setCode(source) }, [source])
  useLayoutEffect(() => {
    const textarea = textareaRef.current
    const selection = pendingSelection.current
    if (!textarea) return
    if (!plain) resizeCodeInput(textarea, mirrorRef.current)
    if (selection && textarea.ownerDocument.activeElement === textarea) {
      const start = Math.min(selection.start, code.length)
      const end = Math.min(selection.end, code.length)
      if (textarea.selectionStart !== start || textarea.selectionEnd !== end || textarea.selectionDirection !== selection.direction)
        textarea.setSelectionRange(start, end, selection.direction)
      textarea.scrollLeft = selection.scrollLeft
      textarea.scrollTop = selection.scrollTop
    }
    syncScroll(textarea)
    pendingSelection.current = null
  }, [code, plain, prismLanguage])

  const updateCode = (value: string, selection: Selection) => {
    if (readOnly) return
    pendingSelection.current = selection
    setCode(value)
    onChange(value)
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

  return <div className={plain ? 'sk-code sk-code-source' : 'sk-code'} contentEditable={false}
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
      {plain ? <div className="sk-code-source-language">{language}</div> : <><span /><span /><span /></>}
      <div className="sk-code-actions">
        {toolbar}
        <button type="button" className={`sk-code-copy is-${copyState}`} aria-label={copyLabel} title={copyLabel} onClick={() => void copyCode()}>
          {copyState === 'copied' ? <Check size={14} /> : <Copy size={14} />}
          <span className="sk-code-copy-status" aria-live="polite">{copyLabel}</span>
        </button>
      </div>
    </div>
    <div className="sk-code-body">
      {plain ? <>
        <div className="sk-code-line-gutter" style={{ width: `calc(${String(lineCount).length}ch + 24px)` }} aria-hidden="true">
          <pre ref={lineNumbersRef} className="sk-code-line-numbers">{lineNumbers}</pre>
        </div>
        <pre ref={mirrorRef} className="sk-code-source-mirror" aria-hidden="true"><code data-code-range-source>{displayedCode}</code></pre>
      </> : <pre ref={mirrorRef} className={`sk-code-highlight language-${prismLanguage}`} aria-hidden="true"><code data-code-range-source dangerouslySetInnerHTML={{ __html: highlighted || ' ' }} /></pre>}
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
        onScroll={event => syncScroll(event.currentTarget)}
      />
    </div>
  </div>
}
