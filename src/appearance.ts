import { createContext, useContext, useMemo } from 'react'

export const EditorColor = createContext<'light' | 'dark'>('light')
export const useEditorColor = () => useContext(EditorColor)

const mappedColors = new Map<string, string>()
let swatch: CanvasRenderingContext2D | null | undefined

function colorBytes(color: string): readonly number[] | undefined {
  const hex = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.exec(color)?.[1]
  if (hex) {
    const expanded = hex.length <= 4 ? Array.from(hex, digit => digit + digit).join('') : hex
    return [0, 2, 4, 6].map(offset => parseInt(expanded.slice(offset, offset + 2) || 'ff', 16))
  }
  if (swatch === undefined && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    swatch = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!swatch) return
  swatch.clearRect(0, 0, 1, 1)
  swatch.fillStyle = 'transparent'
  swatch.fillStyle = color
  swatch.fillRect(0, 0, 1, 1)
  return Array.from(swatch.getImageData(0, 0, 1, 1).data)
}

/** Document colors are resolved by the active surface. Model and clipboard values stay intact. */
export function displayColor(color: unknown, mode: 'light' | 'dark', role: 'foreground' | 'background' = 'foreground') {
  if (typeof color !== 'string' || !color || /^(?:none|transparent|currentcolor)$/i.test(color)) return typeof color === 'string' ? color : undefined
  if (mode === 'light') return color
  const key = `${role}:${color}`
  const cached = mappedColors.get(key)
  if (cached !== undefined) return cached
  const rgba = colorBytes(color)
  if (!rgba?.[3]) return color
  const [red, green, blue, alpha] = rgba
  const channels = [red, green, blue]
  const min = Math.min(...channels), max = Math.max(...channels)
  const midpoint = (min + max) / 2
  const target = role === 'foreground' ? 245 - midpoint * 0.2 : Math.max(23, 82 - midpoint * 0.23)
  const halfRange = (max - min) / 2
  const scale = halfRange ? Math.min(1, (255 - target) / halfRange, target / halfRange) : 0
  const result = `rgba(${channels.map(value => Math.round(target + (value - midpoint) * scale)).join(', ')}, ${alpha / 255})`
  if (mappedColors.size >= 4096) mappedColors.clear()
  mappedColors.set(key, result)
  return result
}

/** Embedded diagrams are painted separately from the original SVG used by exports. */
export function useDiagramDisplayUrl(svg: string) {
  const colorMode = useEditorColor()
  return useMemo(() => {
    if (!svg) return ''
    let view = svg
    if (colorMode === 'dark' && typeof DOMParser !== 'undefined') {
      const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
      const root = parsed.documentElement as unknown as SVGSVGElement
      if (root.localName === 'svg') {
        root.style.colorScheme = 'dark'
        for (const element of root.querySelectorAll<SVGElement>('g,rect,path,polygon,line,ellipse,circle,text,tspan')) {
          const text = element.localName === 'text' || element.localName === 'tspan'
          const fill = element.style.fill || element.getAttribute('fill')
          const stroke = element.style.stroke || element.getAttribute('stroke')
          if (fill && !fill.startsWith('url('))
            element.style.fill = displayColor(fill, 'dark', text ? 'foreground' : 'background') ?? ''
          if (text && !fill) element.style.fill = '#f0f1f3'
          if (stroke && !stroke.startsWith('url('))
            element.style.stroke = displayColor(stroke, 'dark') ?? ''
        }
        view = new XMLSerializer().serializeToString(root)
      }
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(view)}`
  }, [svg, colorMode])
}
