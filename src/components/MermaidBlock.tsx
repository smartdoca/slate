import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { AppWindow, Code, Columns2, ImageIcon } from 'lucide-react'
import { Transforms } from 'slate'
import { DOMEditor } from 'slate-dom'
import { useReadOnly, useSelected, useSlateStatic } from 'slate-react'
import { useEditorColor } from '../appearance'
import { registerCodeSourceReveal } from '../codeSelection'
import { useEditorI18n } from '../i18n'
import { isSelectedElement, shouldOpenMediaPreview } from '../media'
import { useMediaPreview } from '../mediaPreview'
import { createMermaidPreview } from '../mermaidPreview'
import type { MermaidElement } from '../types'
import { CodeSourcePane } from './CodeSourcePane'
import { MediaDownloadMenu, MediaLightbox } from './MediaLightbox'

const views = [
  { key: 'code', label: 'mermaid.viewCode', Icon: Code },
  { key: 'split', label: 'mermaid.viewSplit', Icon: Columns2 },
  { key: 'diagram', label: 'mermaid.viewDiagram', Icon: ImageIcon },
] as const
const minimumPreviewScale = 0.75
const widePreviewThreshold = 720
const widePreviewAspectRatio = 2.4
type MermaidView = (typeof views)[number]['key']
type Preview = Awaited<ReturnType<typeof createMermaidPreview>> & { code: string; colorMode: 'light' | 'dark' }

export function MermaidBlock({ element }: { element: MermaidElement }) {
  const { t } = useEditorI18n()
  const colorMode = useEditorColor()
  const editor = useSlateStatic()
  const readOnly = useReadOnly()
  const selected = useSelected()
  const [view, setView] = useState<MermaidView>('diagram')
  const [preview, setPreview] = useState<Preview>()
  const [failure, setFailure] = useState<Pick<Preview, 'code' | 'colorMode'> & { message: string }>()
  const [viewing, setViewing] = useState(false)
  const [downloadMenu, setDownloadMenu] = useState<{ x: number; y: number; src: string } | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const previewOnClick = useRef(false)
  const code = typeof element.code === 'string' ? element.code : ''
  const hasSource = code.trim().length > 0
  const showDiagram = view !== 'code'
  const visiblePreview = hasSource && preview?.colorMode === colorMode ? preview : undefined
  const previewWidth = hasSource ? Math.ceil(preview?.width ?? 0) : 0
  const previewHeight = hasSource ? Math.ceil(preview?.height ?? 0) : 0
  const minimumWidth = previewWidth > Math.max(widePreviewThreshold, previewHeight * widePreviewAspectRatio)
    ? Math.ceil(previewWidth * minimumPreviewScale)
    : undefined
  const frameSize = previewWidth && previewHeight ? {
    '--sk-mermaid-fitted-height': `${100 * previewHeight / previewWidth}cqi`,
    '--sk-mermaid-min-chart-height': `${(minimumWidth ?? 0) * previewHeight / previewWidth}px`,
  } as CSSProperties : undefined
  const current = visiblePreview?.code === code ? visiblePreview : undefined
  const failed = failure?.code === code && failure.colorMode === colorMode ? failure : undefined
  const pending = showDiagram && hasSource && !current && !failed
  const openPreview = useMediaPreview(element, current ?? { src: '' }, () => setViewing(true))

  useLayoutEffect(() => {
    const block = container.current?.closest<HTMLElement>('[data-block-id]')
    if (!block) return
    return registerCodeSourceReveal(block, () => { setDownloadMenu(null); setView('code') })
  }, [])

  useEffect(() => {
    if (!hasSource || current) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      void createMermaidPreview(code, colorMode).then(result => {
        if (cancelled) return
        setPreview({ ...result, code, colorMode })
        setFailure(undefined)
      }, (error: unknown) => {
        if (cancelled) return
        const message = error instanceof Error ? error.message.slice(0, 350) : ''
        setFailure({ code, colorMode, message })
      })
    }, 140)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [code, colorMode, current, hasSource])

  const selectDiagram = (event: MouseEvent) => {
    if (event.button !== 0) return
    previewOnClick.current = readOnly || selected || isSelectedElement(editor, element)
    event.preventDefault()
    if (!readOnly) {
      Transforms.select(editor, DOMEditor.findPath(editor, element))
      DOMEditor.focus(editor)
    }
  }
  return <div ref={container} className="sk-mermaid" data-view={view} contentEditable={false}>
    <div className="sk-mermaid-views" role="group" aria-label={t('mermaid.views')}>
      {views.map(({ key, label, Icon }) => <button key={key} type="button" aria-label={t(label)} title={t(label)} aria-pressed={view === key}
        onMouseDown={event => event.preventDefault()} onClick={() => { setDownloadMenu(null); setView(key) }}>
        <Icon size={15} aria-hidden="true" />
      </button>)}
    </div>
    <div className="sk-mermaid-panes" style={frameSize}>
      {view !== 'diagram' && <CodeSourcePane key="source" source={code} language="Mermaid" presentation="plain"
        onChange={next => Transforms.setNodes(editor, { code: next }, { at: DOMEditor.findPath(editor, element) })}
      />}
      {showDiagram && <figure className={`sk-mermaid-figure${!readOnly && selected ? ' is-selected' : ''}`} aria-busy={pending || undefined}>
        {visiblePreview ? <div className="sk-mermaid-scroll">
          <button type="button" className="sk-mermaid-preview" aria-label={t('ui.preview')} disabled={!current}
            title={t(readOnly ? 'media.clickToPreview' : 'media.clickToSelectThenPreview')}
            style={view === 'split' ? { minWidth: minimumWidth } : undefined}
            onMouseDown={selectDiagram}
            onContextMenu={event => {
              if (!current) return
              event.preventDefault()
              setDownloadMenu({ x: event.clientX, y: event.clientY, src: current.src })
            }}
            onClick={event => {
              if (current && (event.detail === 0 || shouldOpenMediaPreview(readOnly, previewOnClick.current, event))) openPreview()
            }}>
            <img src={visiblePreview.src} alt={t('mermaid.title')} draggable={false} />
          </button>
        </div> : <div className="sk-mermaid-status">
          <AppWindow size={18} aria-hidden="true" />
          {t(!hasSource ? 'mermaid.empty' : failed ? 'mermaid.invalid' : 'ui.generatingPreview')}
        </div>}
        {failed && <div className="sk-mermaid-feedback" role="status">
          {visiblePreview && <span>{t('mermaid.stale')}</span>}
          {failed.message && <span>{failed.message}</span>}
        </div>}
      </figure>}
    </div>
    {showDiagram && current && downloadMenu?.src === current.src && <MediaDownloadMenu src={current.src}
      downloadName="mermaid.svg" position={downloadMenu} close={() => setDownloadMenu(null)} />}
    {viewing && current && <MediaLightbox src={current.src} alt={t('mermaid.title')} downloadName="mermaid.svg" close={() => setViewing(false)} />}
  </div>
}
