// @vitest-environment jsdom
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RichTextEditor } from './RichTextEditor'
import type { EditorValue, RichTextEditorHandle } from './types'
import { Doc, createYjsAdapter, YjsDocument } from './yjs'

it.each(['code-block', 'mermaid'] as const)('reveals a folded %s and captures its source without writing content', async (type) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (value: string) => value })
  const value: EditorValue = [
    { id: 'title', type: 'paragraph', title: 'h1', children: [{ text: 'Title' }] },
    { id: 'heading', type: 'paragraph', title: 'h2', children: [{ text: 'Heading' }] },
    { id: 'code', type, code: 'first\r\nsecond', children: [{ text: '' }] },
    { id: 'next', type: 'paragraph', title: 'h2', children: [{ text: 'Next heading' }] },
  ]
  const doc = new Doc()
  const runtime = new YjsDocument(doc)
  runtime.initialize(value)
  const onUpdate = vi.fn()
  const unsubscribe = runtime.onLocalUpdate(onUpdate)
  const node = document.body.appendChild(document.createElement('div'))
  const root = createRoot(node)
  const ref = createRef<RichTextEditorHandle>()
  try {
    await act(async () => root.render(
      <RichTextEditor ref={ref} initialValue={value} headingFolding firstLineTitle mode="readonly" locale="en"
        collaboration={createYjsAdapter(runtime)} />,
    ))
    const control = node.querySelector<HTMLButtonElement>('[data-block-id="heading"] .sk-section-toggle')!
    const code = node.querySelector<HTMLElement>('[data-block-id="code"]')!
    expect(node.querySelectorAll('.sk-section-toggle')).toHaveLength(1)
    expect(control.getAttribute('aria-label')).toBe('Collapse section')
    await act(async () => control.click())
    expect(code.hasAttribute('data-sk-section-folded')).toBe(true)
    expect(node.querySelector('[data-block-id="next"]')?.hasAttribute('data-sk-section-folded')).toBe(false)

    if (type === 'mermaid') expect(code.querySelector('textarea')).toBeNull()
    await act(async () => { expect(ref.current!.revealCodeRange('code', 6, 12)?.element).toBe(code.querySelector('textarea')) })
    expect(code.hasAttribute('data-sk-section-folded')).toBe(false)
    const input = code.querySelector('textarea')!
    await act(async () => { input.focus(); input.setSelectionRange(6, 12) })
    const selection = ref.current!.getCodeSelection()!
    expect(selection).toEqual({ blockId: 'code', value: 'first\nsecond', start: 6, end: 12 })
    const anchor = runtime.createCodeCommentAnchor(selection)
    expect(anchor).toMatchObject({ blockId: 'code', quote: 'second' })
    expect(runtime.resolveTextCommentAnchor(anchor)?.codeInputRange).toEqual([6, 12])
    const foreign = runtime.createCommentAnchor('heading', 0, 7)
    expect(runtime.resolveTextCommentAnchor({ ...foreign, blockId: 'code' })).toBeNull()
    expect(onUpdate).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    node.remove()
    unsubscribe()
    runtime.destroy()
    doc.destroy()
    vi.unstubAllGlobals()
  }
})
