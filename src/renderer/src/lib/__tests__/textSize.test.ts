// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyZoom, storedEditorFontSize, storedZoom, zoomStep } from '../textSize'

const setZoom = vi.fn()
beforeEach(() => { localStorage.clear(); setZoom.mockClear(); Object.defineProperty(window, 'api', { configurable: true, value: { window: { setZoom } } }) })

describe('text size', () => {
  it('steps through the levels and stops at the ends', () => {
    expect([zoomStep(100, 1), zoomStep(100, -1), zoomStep(200, 1), zoomStep(80, -1), zoomStep(175, 0)]).toEqual([110, 90, 200, 80, 100])
  })
  it('remembers the zoom, and ignores values it does not offer', () => {
    applyZoom(125)
    expect(setZoom).toHaveBeenCalledWith(1.25)
    expect(storedZoom()).toBe(125)
    localStorage.setItem('postly-zoom', '5000')
    localStorage.setItem('postly-editor-font-size', 'x')
    expect([storedZoom(), storedEditorFontSize()]).toEqual([100, 12])
  })
})
