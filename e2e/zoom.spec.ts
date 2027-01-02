import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test('zoom and editor text size can be changed and are remembered', async ({ window, electronApp }) => {
  const zoom = () => electronApp.evaluate(({ BrowserWindow }) => Math.round(BrowserWindow.getAllWindows()[0].webContents.getZoomFactor() * 100))
  const dialog = window.getByRole('dialog')
  try {
    await window.keyboard.press('Control++')
    await expect.poll(zoom).toBe(110)
    await window.keyboard.press('Control+=')
    await expect.poll(zoom).toBe(125)
    await reloadApp(window)
    await expect.poll(zoom).toBe(125)
    await window.keyboard.press('Control+-')
    await expect.poll(zoom).toBe(110)

    await window.keyboard.press('Control+,')
    await dialog.getByText('Appearance', { exact: true }).first().click()
    await expect(dialog.getByLabel('Zoom')).toHaveValue('110')
    await window.keyboard.press('Control+0')
    await expect.poll(zoom).toBe(100)
    await expect(dialog.getByLabel('Zoom')).toHaveValue('100')
    await dialog.getByLabel('Text size in editors').selectOption('18')
    await window.keyboard.press('Escape')

    await window.evaluate(async () => {
      const folder = await window.api.folders.create({ name: 'Zoom collection' }) as { data: { id: string } }
      const request = await window.api.requests.create({ folderId: folder.data.id, name: 'Zoom request', method: 'POST' }) as { data: { id: string } }
      await window.api.requests.update({ id: request.data.id, bodyType: 'raw-json', bodyContent: '{}' })
    })
    await reloadApp(window)
    await window.getByRole('treeitem', { name: /Zoom request/ }).click()
    await window.getByRole('tab', { name: 'Body' }).click()
    await expect(window.locator('.monaco-editor .view-lines').first()).toHaveCSS('font-size', '18px')
  } finally {
    await window.evaluate(() => { localStorage.removeItem('postly-zoom'); localStorage.removeItem('postly-editor-font-size') })
    await reloadApp(window)
  }
})

test('there is a menu on macOS only, where copy and paste need it', async ({ electronApp }) => {
  const roles = await electronApp.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((i) => i.role?.toLowerCase()) ?? null)
  expect(roles).toEqual(process.platform === 'darwin' ? ['appmenu', 'editmenu', 'windowmenu'] : null)
})
