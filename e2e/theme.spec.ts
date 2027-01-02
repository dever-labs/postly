import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

async function chooseTheme(window: Page, label: string) {
  await window.getByRole('button', { name: 'Settings', exact: true }).click()
  await window.getByRole('dialog').getByText('Appearance', { exact: true }).first().click()
  await window.getByRole('dialog').getByText(label, { exact: true }).click()
  await window.keyboard.press('Escape')
}

/** WCAG contrast of each part of the URL against the page, with translucent backgrounds blended in. */
function urlContrast(window: Page): Promise<number[]> {
  return window.getByTestId('url-input').evaluate((input) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    if (!canvas) throw new Error('no canvas')
    const pixel = (...colors: string[]) => {
      canvas.clearRect(0, 0, 1, 1)
      for (const color of colors) { canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1) }
      return canvas.getImageData(0, 0, 1, 1).data
    }
    const luminance = (data: Uint8ClampedArray) => {
      const [r, g, b] = [...data].slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const field = getComputedStyle(input).backgroundColor
    return [...(input.parentElement as HTMLElement).querySelectorAll('div[aria-hidden] > span')].map((part) => {
      const { color, backgroundColor } = getComputedStyle(part)
      const [light, dark] = [luminance(pixel(field, backgroundColor)), luminance(pixel(field, backgroundColor, color))].sort((a, b) => b - a)
      return (light + 0.05) / (dark + 0.05)
    })
  })
}

test.describe('Theme', () => {
  test.beforeAll(async ({ window }) => {
    await window.evaluate(async () => {
      const { data: env } = await window.api.environments.create({ name: 'Theme' }) as { data: { id: string } }
      await window.api.environments.vars.upsert({ envId: env.id, key: 'KNOWN', value: 'x' })
      await window.api.environments.setActive({ id: env.id })
      const { data } = await window.api.collections.create({ name: 'Theme collection' }) as { data: { id: string } }
      const request = await window.api.requests.create({ folderId: data.id, name: 'Themed' }) as { data: { id: string } }
      await window.api.requests.update({ id: request.data.id, url: 'https://{{KNOWN}}/{{UNKNOWN}}/path' })
    })
    await reloadApp(window)
    await window.getByText('Themed', { exact: true }).first().click()
  })

  test.afterAll(({ window }) => chooseTheme(window, 'Dark'))

  for (const label of ['Light', 'Dark']) {
    test(`URLs stay readable right after switching to ${label}`, async ({ window }) => {
      await chooseTheme(window, label)
      await expect.poll(async () => Math.min(...await urlContrast(window))).toBeGreaterThanOrEqual(4.5)
      expect(await urlContrast(window)).toHaveLength(5)
    })
  }

  test('System follows the OS, also after a restart and when the OS switches', async ({ window }) => {
    const isLight = () => window.evaluate(() => document.documentElement.classList.contains('light'))
    await chooseTheme(window, 'System')
    await window.emulateMedia({ colorScheme: 'light' })
    await expect.poll(isLight).toBe(true)
    await expect.poll(async () => Math.min(...await urlContrast(window))).toBeGreaterThanOrEqual(4.5)
    await reloadApp(window)
    expect(await isLight()).toBe(true)
    await window.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(isLight).toBe(false)
    await window.emulateMedia({ colorScheme: null })
  })
})
