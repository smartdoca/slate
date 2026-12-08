import { describe, expect, it } from 'vitest'
import { displayColor } from './appearance'

describe('document display colors', () => {
  it('keeps authored light-mode colors and emits absolute colors for dark mode', () => {
    expect(displayColor('#000', 'light')).toBe('#000')
    expect(displayColor('#FFFFFF', 'light', 'background')).toBe('#FFFFFF')
    expect(displayColor('#000', 'dark')).toBe('rgba(245, 245, 245, 1)')
    expect(displayColor('#FFFFFF', 'dark', 'background')).toBe('rgba(23, 23, 23, 1)')
  })

  it('preserves the alpha channel and transparent fills', () => {
    expect(displayColor('#0008', 'dark')).toBe('rgba(245, 245, 245, 0.5333333333333333)')
    expect(displayColor('#fff0', 'dark', 'background')).toBe('#fff0')
    expect(displayColor('transparent', 'dark')).toBe('transparent')
  })
})
