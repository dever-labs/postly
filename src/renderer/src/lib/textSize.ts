export const ZOOM_LEVELS = [80, 90, 100, 110, 125, 150, 175, 200] as const
export const EDITOR_FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24] as const
const DEFAULT_ZOOM = 100
const DEFAULT_FONT_SIZE = 12

const ZOOM_KEY = 'postly-zoom'
const FONT_KEY = 'postly-editor-font-size'

const stored = (key: string, allowed: readonly number[], fallback: number): number => {
  const value = Number(localStorage.getItem(key))
  return allowed.includes(value) ? value : fallback
}
export const storedZoom = (): number => stored(ZOOM_KEY, ZOOM_LEVELS, DEFAULT_ZOOM)
export const storedEditorFontSize = (): number => stored(FONT_KEY, EDITOR_FONT_SIZES, DEFAULT_FONT_SIZE)
export const saveEditorFontSize = (size: number): void => localStorage.setItem(FONT_KEY, String(size))

/** Zooms the whole window and remembers it. */
export function applyZoom(percent: number): void {
  localStorage.setItem(ZOOM_KEY, String(percent))
  window.api.window.setZoom(percent / 100)
}

/** The next level up or down, or the normal size for 0. Stays the same at the end of the range. */
export function zoomStep(current: number, direction: 1 | -1 | 0): number {
  if (direction === 0) return DEFAULT_ZOOM
  const next = direction > 0 ? ZOOM_LEVELS.find((z) => z > current) : ZOOM_LEVELS.findLast((z) => z < current)
  return next ?? current
}
