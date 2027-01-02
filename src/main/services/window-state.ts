import fs from 'fs'
import type { BrowserWindow, Rectangle } from 'electron'

export interface WindowState { bounds: Partial<Rectangle> & { width: number; height: number }; maximized: boolean }

export const MIN_SIZE = { width: 900, height: 600 }
const DEFAULT: WindowState = { bounds: { width: 1280, height: 800 }, maximized: false }
/** How much of the top of the window must be on a screen, so that it can be seen and dragged. */
const GRIP = { width: 120, height: 40 }
const SAVE_DELAY_MS = 500

const overlap = (aStart: number, aSize: number, bStart: number, bSize: number): number =>
  Math.min(aStart + aSize, bStart + bSize) - Math.max(aStart, bStart)

/** Checks a saved state against the screens there are now: another monitor may be gone, or smaller. */
export function fitToScreens(saved: unknown, workAreas: Rectangle[]): WindowState {
  const { bounds: b, maximized } = (saved ?? {}) as { bounds?: Partial<Rectangle>; maximized?: unknown }
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return DEFAULT
  const { x, y, width, height } = b as Rectangle
  const area = workAreas.find((a) => overlap(x, width, a.x, a.width) >= GRIP.width && y >= a.y - GRIP.height && overlap(y, GRIP.height, a.y, a.height) >= GRIP.height / 2)
  const limit = area ?? workAreas[0] ?? { x: 0, y: 0, ...DEFAULT.bounds }
  const size = {
    width: Math.max(MIN_SIZE.width, Math.min(Math.round(width), limit.width)),
    height: Math.max(MIN_SIZE.height, Math.min(Math.round(height), limit.height)),
  }
  // Without a position the window opens in the middle of the main screen
  return { bounds: area ? { x: Math.round(x), y: Math.round(y), ...size } : size, maximized: maximized === true }
}

/** Read before the database is open, so it has its own small file. */
export function readWindowState(file: string, workAreas: Rectangle[]): WindowState {
  try { return fitToScreens(JSON.parse(fs.readFileSync(file, 'utf8')), workAreas) } catch { return DEFAULT }
}

export function rememberWindowState(win: BrowserWindow, file: string): void {
  let timer: NodeJS.Timeout | undefined
  const save = (): void => {
    clearTimeout(timer)
    if (win.isDestroyed()) return
    // Normal bounds are those to go back to from maximised, minimised or full screen
    const state: WindowState = { bounds: win.getNormalBounds(), maximized: win.isMaximized() }
    try { fs.writeFileSync(file, JSON.stringify(state)) } catch { /* only a convenience */ }
  }
  const saveSoon = (): void => { clearTimeout(timer); timer = setTimeout(save, SAVE_DELAY_MS) }
  win.on('resize', saveSoon)
  win.on('move', saveSoon)
  win.on('maximize', saveSoon)
  win.on('unmaximize', saveSoon)
  win.on('close', save)
  win.on('closed', () => clearTimeout(timer))
}
