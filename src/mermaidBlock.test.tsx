// @vitest-environment jsdom
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RichTextEditor } from './RichTextEditor'
import { createMermaidBlock } from './mermaidBlock'
import type { RichTextEditorHandle } from './types'

vi.mock('./mermaidPreview', () => ({
  createMermaidPreview: vi.fn(async () => ({ src: 'data:image/svg+xml,%3Csvg%2F%3E', width: 120, height: 60 })),
}))

it('keeps the three views local, exposes code copy, and opens as an image after remounting', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.useFakeTimers()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const ref = createRef<RichTextEditorHandle>()
  const code = 'flowchart LR\n  A --> B\n\n  B --> C\n'
  const value = [createMermaidBlock(code)]
  const onPreview = vi.fn()
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  try {
    const render = (key: string) => root.render(createElement(RichTextEditor, { key, ref, initialValue: value, onMediaPreview: onPreview }))
    await act(async () => render('first'))
    await act(async () => vi.advanceTimersByTimeAsync(160))
    expect(createMermaidBlock().code).toBe('')
    expect(host.querySelector('.sk-mermaid img')).not.toBeNull()
    expect(host.querySelector('.sk-code-editor')).toBeNull()
    const modes = host.querySelector('.sk-mermaid-panes > .sk-mermaid-views')
    expect(modes?.querySelectorAll('button')).toHaveLength(3)
    const preview = host.querySelector<HTMLButtonElement>('.sk-mermaid-preview')!
    expect(host.querySelector('.sk-mermaid-image-actions')).toBeNull()
    await act(async () => { preview.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 25, clientY: 35 })) })
    expect(Array.from(document.querySelectorAll('.sk-media-context-menu button'), button => button.textContent)).toEqual(['复制图片', '下载图片'])
    await act(async () => { document.dispatchEvent(new MouseEvent('pointerdown')) })
    await act(async () => { preview.click() })
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ id: value[0].id, type: 'mermaid' })] }))
    await act(async () => { host.querySelector<HTMLButtonElement>('button[aria-label="双列"]')!.click() })
    expect(host.querySelector<HTMLTextAreaElement>('.sk-code-editor')?.value).toBe(code)
    expect(host.querySelector('.sk-code-line-numbers')?.textContent).toBe('1\n2\n3\n4\n5')
    expect(host.querySelector('.sk-code-line-gutter')?.getAttribute('aria-hidden')).toBe('true')
    expect(host.querySelector('.sk-code-highlight')).toBeNull()
    await act(async () => { host.querySelector<HTMLButtonElement>('.sk-code-copy')!.click() })
    expect(writeText).toHaveBeenCalledWith(code)
    const textarea = host.querySelector('.sk-code-editor')
    await act(async () => { host.querySelector<HTMLButtonElement>('button[aria-label="纯代码"]')!.click() })
    expect(host.querySelector('.sk-mermaid img')).toBeNull()
    expect(host.querySelector('.sk-mermaid-panes > .sk-mermaid-views')).toBe(modes)
    expect(host.querySelector('.sk-code-editor')).toBe(textarea)
    expect(host.querySelector('.sk-code-source-language')?.textContent).toBe('Mermaid')
    expect(ref.current!.getValue()).toEqual(value)
    await act(async () => render('reloaded'))
    await act(async () => vi.advanceTimersByTimeAsync(160))
    expect(host.querySelector('.sk-mermaid img')).not.toBeNull()
    expect(host.querySelector('.sk-code-editor')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    host.remove()
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
    else Reflect.deleteProperty(navigator, 'clipboard')
    vi.useRealTimers()
  }
})
