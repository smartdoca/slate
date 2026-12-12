import { createId } from './data'
import type { MermaidElement } from './types'

export function createMermaidBlock(code = ''): MermaidElement {
  return { id: createId(), type: 'mermaid', code, children: [{ text: '' }] }
}
