import { createContext, useContext, useMemo } from 'react'

export const EditorColor = createContext<'light' | 'dark'>('light')
export const useEditorColor = () => useContext(EditorColor)

/** Document colors are resolved by the active surface. Model and clipboard values stay intact. */
export function displayColor(color: unknown, role: 'foreground' | 'background' = 'foreground') {
  if (typeof color !== 'string' || !color || /^(?:none|transparent|currentcolor)$/i.test(color)) return typeof color === 'string' ? color : undefined
  const lightness = role === 'foreground'
    ? 'clamp(75, calc(96 - l * 0.2), 96)'
    : 'clamp(9, calc(32 - l * 0.23), 32)'
  return `light-dark(${color}, hsl(from ${color} h min(s, 65) ${lightness} / alpha))`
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
            element.style.fill = displayColor(fill, text ? 'foreground' : 'background') ?? ''
          if (text && !fill) element.style.fill = '#f0f1f3'
          if (stroke && !stroke.startsWith('url('))
            element.style.stroke = displayColor(stroke) ?? ''
        }
        view = new XMLSerializer().serializeToString(root)
      }
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(view)}`
  }, [svg, colorMode])
}
