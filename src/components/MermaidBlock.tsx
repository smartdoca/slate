import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { AppWindow, Code, Columns2, Copy, ImageIcon, Maximize2 } from 'lucide-react'
import { Transforms } from 'slate'
import { DOMEditor } from 'slate-dom'
import { useReadOnly, useSelected, useSlateStatic } from 'slate-react'
import { useEditorI18n } from '../i18n'
import { isSelectedElement, shouldOpenMediaPreview } from '../media'
import { useMediaPreview } from '../mediaPreview'
import { createMermaidPreview } from '../mermaidPreview'
import type { MermaidElement } from '../types'
import { CodeSourcePane } from './CodeSourcePane'
import { copyImage, downloadImage, downloadImageAsPng, MediaLightbox } from './MediaLightbox'

const views = [
  { key: 'code', label: 'mermaid.viewCode', Icon: Code },
  { key: 'split', label: 'mermaid.viewSplit', Icon: Columns2 },
  { key: 'diagram', label: 'mermaid.viewDiagram', Icon: ImageIcon },
] as const
type MermaidView = (typeof views)[number]['key']
type Preview = Awaited<ReturnType<typeof createMermaidPreview>> & { code: string }

export function MermaidBlock({ element }: { element: MermaidElement }) {
  const { t } = useEditorI18n()
  const editor = useSlateStatic()
  const readOnly = useReadOnly()
  const selected = useSelected()
  const [view, setView] = useState<MermaidView>('diagram')
  const [preview, setPreview] = useState<Preview>()
  const [failure, setFailure] = useState<{ code: string; message: string }>()
  const [viewing, setViewing] = useState(false)
  const [imageActionFailed, setImageActionFailed] = useState(false)
  const previewOnClick = useRef(false)
  const code = typeof element.code === 'string' ? element.code : ''
  const hasSource = code.trim().length > 0
  const showDiagram = view !== 'code'
  const current = preview?.code === code ? preview : undefined
  const failed = failure?.code === code ? failure : undefined
  const pending = showDiagram && hasSource && !current && !failed
  const openPreview = useMediaPreview(element, current ?? { src: '' }, () => setViewing(true))

  useEffect(() => {
    if (!showDiagram || !hasSource || current) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      void createMermaidPreview(code).then(result => {
        if (cancelled) return
        setPreview({ ...result, code })
        setFailure(undefined)
      }, (error: unknown) => {
        if (cancelled) return
        const message = error instanceof Error ? error.message.slice(0, 350) : ''
        setFailure({ code, message })
      })
    }, 140)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [code, current, hasSource, showDiagram])

  const selectDiagram = (event: MouseEvent) => {
    previewOnClick.current = readOnly || selected || isSelectedElement(editor, element)
    event.preventDefault()
    if (!readOnly) {
      Transforms.select(editor, DOMEditor.findPath(editor, element))
      DOMEditor.focus(editor)
    }
  }
  const runImageAction = (action: (url: string) => Promise<void>) => {
    if (!current) return
    void action(current.src).then(() => setImageActionFailed(false), () => setImageActionFailed(true))
  }
  const visiblePreview = hasSource ? preview : undefined

  return <div className="sk-mermaid" data-view={view} contentEditable={false}>
    <div className="sk-mermaid-views" role="group" aria-label={t('mermaid.views')}>
      {views.map(({ key, label, Icon }) => <button key={key} type="button" aria-label={t(label)} title={t(label)} aria-pressed={view === key}
        onMouseDown={event => event.preventDefault()} onClick={() => setView(key)}>
        <Icon size={15} aria-hidden="true" />
      </button>)}
    </div>
    <div className="sk-mermaid-panes">
      {view !== 'diagram' && <CodeSourcePane key="source" source={code} language="Mermaid"
        onChange={next => Transforms.setNodes(editor, { code: next }, { at: DOMEditor.findPath(editor, element) })}
      />}
      {showDiagram && <figure className="sk-mermaid-figure" aria-busy={pending || undefined}>
        {visiblePreview ? <button type="button" className="sk-mermaid-preview" aria-label={t('ui.preview')} disabled={!current}
          onMouseDown={selectDiagram}
          onClick={event => {
            if (current && (event.detail === 0 || shouldOpenMediaPreview(readOnly, previewOnClick.current, event))) openPreview()
          }}>
          <img src={visiblePreview.src} alt={t('mermaid.title')} draggable={false} />
        </button> : <div className="sk-mermaid-status">
          <AppWindow size={18} aria-hidden="true" />
          {t(!hasSource ? 'mermaid.empty' : failed ? 'mermaid.invalid' : 'ui.generatingPreview')}
        </div>}
        {failed && <div className="sk-mermaid-feedback" role="status">
          {visiblePreview && <span>{t('mermaid.stale')}</span>}
          {failed.message && <span>{failed.message}</span>}
        </div>}
        {current && <div className="sk-mermaid-image-actions" role="group" aria-label={t('mermaid.imageActions')}>
          <button type="button" title={t('ui.preview')} aria-label={t('ui.preview')} onClick={openPreview}><Maximize2 size={15} /></button>
          <button type="button" title={t('ui.copyImage')} aria-label={t('ui.copyImage')} onClick={() => runImageAction(copyImage)}><Copy size={15} /></button>
          <button type="button" title={t('mermaid.downloadPng')} aria-label={t('mermaid.downloadPng')} onClick={() => runImageAction(url => downloadImageAsPng(url, 'mermaid.png'))}>PNG</button>
          <button type="button" title={t('mermaid.downloadSvg')} aria-label={t('mermaid.downloadSvg')} onClick={() => downloadImage(current.src, 'mermaid.svg')}>SVG</button>
        </div>}
        {imageActionFailed && <div className="sk-mermaid-feedback" role="status">{t('mermaid.imageError')}</div>}
      </figure>}
    </div>
    {viewing && current && <MediaLightbox src={current.src} alt={t('mermaid.title')} downloadName="mermaid.svg" close={() => setViewing(false)} />}
  </div>
}
