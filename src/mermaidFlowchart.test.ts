// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { readMermaidFlowchart } from './mermaidFlowchart'

it('lays out real Mermaid LR source with editable shapes, links and group membership', async () => {
  const chart = await readMermaidFlowchart('```mermaid\nflowchart LR\nsubgraph S[Stage]\nA[Start] -->|go| B{Review}\nend\nB -.-> C((Done))\n```')
  expect(chart.nodes).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'S', label: 'Stage', isGroup: true }),
    expect.objectContaining({ id: 'A', label: 'Start', parentId: 'S' }),
    expect.objectContaining({ id: 'B', label: 'Review', shape: 'diamond' }),
  ]))
  expect(chart.nodes.find(node => node.id === 'C')!.x).toBeGreaterThan(chart.nodes.find(node => node.id === 'A')!.x)
  expect(chart.edges).toEqual(expect.arrayContaining([
    expect.objectContaining({ start: 'A', end: 'B', label: 'go' }),
    expect.objectContaining({ start: 'B', end: 'C', pattern: 'dotted' }),
  ]))
  await expect(readMermaidFlowchart('flowchart TD\nA --> B')).rejects.toThrow('flowchart LR')
})
