import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { fitToScreens, readWindowState } from '../window-state'

const main = { x: 0, y: 25, width: 1920, height: 1055 }
const left = { x: -1600, y: 0, width: 1600, height: 900 }
const bounds = (x: number, y: number, width = 1000, height = 700) => ({ bounds: { x, y, width, height }, maximized: false })

describe('fitToScreens', () => {
  it('keeps a window that is on a screen, also on a second one or partly outside', () => {
    expect(fitToScreens(bounds(100, 100), [main])).toEqual(bounds(100, 100))
    expect(fitToScreens(bounds(-1500, 50), [main, left])).toEqual(bounds(-1500, 50))
    expect(fitToScreens(bounds(1700, 900), [main])).toEqual(bounds(1700, 900))
  })

  it('opens in the middle when the screen is gone or the top cannot be reached', () => {
    for (const lost of [bounds(-1500, 50), bounds(1900, 100), bounds(100, -400), bounds(100, 1079)]) {
      expect(fitToScreens(lost, [main])).toEqual({ bounds: { width: 1000, height: 700 }, maximized: false })
    }
  })

  it('makes the window fit a smaller screen, but not too small', () => {
    expect(fitToScreens(bounds(0, 30, 4000, 3000), [main]).bounds).toMatchObject({ width: 1920, height: 1055 })
    expect(fitToScreens(bounds(0, 30, 10, 10), [main]).bounds).toMatchObject({ width: 900, height: 600 })
  })

  it('keeps maximised', () => {
    expect(fitToScreens({ ...bounds(0, 30), maximized: true }, [main]).maximized).toBe(true)
  })

  it.each([null, 'text', {}, { bounds: { x: 'a', y: 0, width: 1, height: 1 } }])('uses the default for %j', (saved) => {
    expect(fitToScreens(saved, [main])).toEqual({ bounds: { width: 1280, height: 800 }, maximized: false })
  })
})

it('uses the default when the file is missing or damaged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-window-'))
  const file = path.join(dir, 'window.json')
  expect(readWindowState(file, [main]).bounds).toEqual({ width: 1280, height: 800 })
  fs.writeFileSync(file, '{"bounds":')
  expect(readWindowState(file, [main]).bounds).toEqual({ width: 1280, height: 800 })
  fs.rmSync(dir, { recursive: true })
})
