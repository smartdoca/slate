let nextRenderId = 0

export async function createMermaidPreview(code: string) {
  if (typeof code !== 'string' || !code.trim()) throw new Error('Empty Mermaid source')
  // Keep the chart render options local to the editors that use this distribution.
  const { default: mermaid } = await import('mermaid/dist/mermaid.esm.min.mjs')
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    suppressErrorRendering: true,
  })
  const { svg } = await mermaid.render(`sk-mermaid-render-${++nextRenderId}`, code)
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw new Error('Invalid Mermaid SVG')
  const [, , width, height] = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    root.setAttribute('width', String(Math.ceil(width)))
    root.setAttribute('height', String(Math.ceil(height)))
  }
  const image = new XMLSerializer().serializeToString(root)
  return {
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}`,
    width: Number.isFinite(width) && width > 0 ? width : undefined,
    height: Number.isFinite(height) && height > 0 ? height : undefined,
  }
}
