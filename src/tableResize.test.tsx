// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { createTableBlock } from './api'
import { useTableResize } from './components/useTableResize'

it('coalesces resize previews and uses the releasing pointer even before the next frame', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const table = createTableBlock(2, 2)
  const run = vi.fn()
  const startWidth = table.columns[0].width
  const total = startWidth + table.columns[1].width
  function Fixture() {
    const ref = useRef<HTMLTableElement>(null)
    const resize = useTableResize(ref, table, false, run)
    return <div style={{ width: total }}>
      <table ref={ref} style={{ width: total }}><colgroup><col style={{ width: startWidth }} /></colgroup></table>
      <div role="separator" onPointerDown={event => resize.start(event, 'column', 0)} />
    </div>
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const frame = vi.fn((_callback: FrameRequestCallback) => 1)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', frame)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  try {
    await act(async () => root.render(<Fixture />))
    const handle = host.querySelector<HTMLElement>('[role="separator"]')!
    Object.assign(handle, { setPointerCapture: vi.fn(), hasPointerCapture: () => false })
    const send = (type: string, clientX: number, pointerId = 1) => {
      handle.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId }))
    }
    const col = host.querySelector('col')!
    send('pointerdown', 100)
    send('pointermove', 120)
    send('pointermove', 140)
    send('pointerup', 200, 2)
    expect(frame).toHaveBeenCalledTimes(1)
    expect(run).not.toHaveBeenCalled()
    frame.mock.calls[0][0](0)
    expect(col.style.width).toBe(`${startWidth + 40}px`)
    send('pointermove', 150)
    await act(async () => send('pointerup', 163))
    expect(cancel).toHaveBeenCalledWith(1)
    expect(run).toHaveBeenCalledExactlyOnceWith({
      type: 'resizeColumn', tableId: table.id, id: table.columns[0].id, size: startWidth + 63,
    })
    expect(col.style.width).toBe(`${startWidth}px`)
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
