let nextRenderId = 0
let previewQueue = Promise.resolve()

const palettes = {
  light: {
    darkMode: false,
    background: '#ffffff',
    primaryColor: '#f1f5fb',
    primaryBorderColor: '#758aa6',
    primaryTextColor: '#192b43',
    lineColor: '#536c89',
    textColor: '#192b43',
    nodeTextColor: '#192b43',
    edgeLabelBackground: '#ffffff',
    clusterBkg: '#f8fafc',
    clusterBorder: '#879ab3',
  },
  dark: {
    darkMode: true,
    background: '#1b1d20',
    primaryColor: '#253244',
    primaryBorderColor: '#879fbe',
    primaryTextColor: '#f0f5ff',
    lineColor: '#a2b7d2',
    textColor: '#e2eaf6',
    nodeTextColor: '#f0f5ff',
    edgeLabelBackground: '#1b1d20',
    clusterBkg: '#222a35',
    clusterBorder: '#7188a6',
  },
}

async function renderMermaidPreview(code: string, colorMode: keyof typeof palettes) {
  // Mermaid site configuration is shared within a distribution. Keep previews,
  // the native importer, and the host Markdown renderer on separate instances.
  const { default: mermaid } = await import('mermaid/dist/mermaid.esm.mjs')
  const palette = palettes[colorMode]
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily: 'Inter, system-ui, sans-serif',
    themeVariables: { ...palette, fontSize: '15px' },
    themeCSS: '.node rect.basic.label-container { rx: 6px; ry: 6px; }',
    flowchart: { curve: 'rounded', diagramPadding: 20, nodeSpacing: 34, rankSpacing: 56, useMaxWidth: false },
    sequence: { actorMargin: 36, width: 106, height: 42, messageMargin: 28, diagramMarginX: 16, diagramMarginY: 16 },
  })
  const { svg } = await mermaid.render(`sk-mermaid-render-${++nextRenderId}`, code)
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw new Error('Invalid Mermaid SVG')
  const [x, y, width, height] = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
  const hasDimensions = [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0
  if (hasDimensions) {
    root.setAttribute('width', String(Math.ceil(width)))
    root.setAttribute('height', String(Math.ceil(height)))
    // Carry the diagram background with the SVG when it is previewed or copied.
    const configured = mermaid.mermaidAPI.getConfig().themeVariables?.background
    const background = typeof configured === 'string' && globalThis.CSS?.supports('color', configured) ? configured : palette.background
    const surface = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect')
    surface.setAttribute('x', String(x))
    surface.setAttribute('y', String(y))
    surface.setAttribute('width', String(width))
    surface.setAttribute('height', String(height))
    surface.setAttribute('fill', background)
    surface.setAttribute('aria-hidden', 'true')
    root.prepend(surface)
  }
  const image = new XMLSerializer().serializeToString(root)
  return {
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}`,
    width: hasDimensions ? width : undefined,
    height: hasDimensions ? height : undefined,
  }
}

export async function createMermaidPreview(code: string, colorMode: keyof typeof palettes) {
  if (typeof code !== 'string' || !code.trim()) throw new Error('Empty Mermaid source')
  // Configure and render together so queued light and dark previews use their own palette.
  const preview = previewQueue.then(() => renderMermaidPreview(code, colorMode))
  previewQueue = preview.then(() => undefined, () => undefined)
  return preview
}
