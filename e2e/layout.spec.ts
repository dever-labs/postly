import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test('the response can be shown beside the request, and the divider is adjustable and remembered', async ({ window }) => {
  const server = http.createServer((_, res) => { res.setHeader('content-type', 'application/json'); res.end('{"hello":"layout"}') })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const split = window.getByTestId('editor-split')
  const divider = window.getByRole('separator', { name: 'Resize request and response' })
  const size = async (id: string) => (await window.getByTestId(id).boundingBox())!
  const open = () => window.getByRole('treeitem', { name: /Layout request/ }).click()
  try {
    await window.evaluate(async () => {
      localStorage.removeItem('postly-editor-layout')
      const folder = await window.api.folders.create({ name: 'Layout collection' }) as { data: { id: string } }
      await window.api.requests.create({ folderId: folder.data.id, name: 'Layout request' })
    })
    await reloadApp(window)
    await open()
    await window.getByTestId('url-input').fill(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await window.getByTestId('send-button').click()
    await expect(window.getByTestId('response-status')).toContainText('200')

    // Stacked, with half the space each
    let [request, response] = [await size('request-pane'), await size('response-pane')]
    expect(response.y).toBeGreaterThan(request.y)
    expect(Math.abs(request.height - response.height)).toBeLessThan(15)

    await window.getByTestId('layout-toggle').click()
    await expect(split).toHaveAttribute('data-layout', 'side')
    ;[request, response] = [await size('request-pane'), await size('response-pane')]
    expect(response.y).toBe(request.y)
    expect(response.x).toBeGreaterThan(request.x)
    // The keyboard, the mouse and a double-click
    await divider.focus()
    await window.keyboard.press('ArrowRight')
    await expect(divider).toHaveAttribute('aria-valuenow', '55')
    const box = (await divider.boundingBox())!
    await window.mouse.move(box.x + 4, box.y + 100)
    await window.mouse.down()
    await window.mouse.move(box.x - 150, box.y + 100, { steps: 4 })
    await window.mouse.up()
    expect((await size('request-pane')).width).toBeLessThan(request.width - 50)
    const chosen = await divider.getAttribute('aria-valuenow')

    await reloadApp(window)
    await open()
    await expect(split).toHaveAttribute('data-layout', 'side')
    await expect(divider).toHaveAttribute('aria-valuenow', chosen!)
    await divider.dblclick()
    await expect(divider).toHaveAttribute('aria-valuenow', '50')
  } finally {
    await window.evaluate(() => localStorage.removeItem('postly-editor-layout'))
    await reloadApp(window)
    server.close()
  }
})
