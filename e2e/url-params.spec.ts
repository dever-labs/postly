import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test.describe('URL and Params', () => {
  let server: http.Server
  let base = ''
  const seen: string[] = []

  test.beforeAll(async () => {
    server = http.createServer((req, res) => { seen.push(req.url ?? ''); res.end('ok') })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  test.afterAll(() => { server.close() })

  test('stay in step, and path parameters are filled in', async ({ window }) => {
    const name = `Params ${Date.now()}`
    await window.evaluate(async ([name, url]: string[]) => {
      await window.api.proxy.set({ mode: 'none', url: '', username: '', password: '', bypass: '' })
      const folder = await window.api.folders.create({ name: `${name} collection` }) as { data: { id: string } }
      const request = await window.api.requests.create({ folderId: folder.data.id, name }) as { data: { id: string } }
      // Saved by an older version: one parameter in the URL and one in the table
      await window.api.requests.update({ id: request.data.id, url: `${url}/old?a=1`, params: JSON.stringify([{ id: 'b', key: 'b', value: '2', enabled: true }]) })
    }, [name, base])
    await reloadApp(window)
    await window.getByRole('treeitem', { name: new RegExp(`${name}$`) }).click()

    const url = window.getByTestId('url-input')
    const keys = window.getByPlaceholder('Key')
    const send = async (expected: string) => {
      const count = seen.length
      await window.getByTestId('send-button').click()
      await expect.poll(() => seen.length).toBe(count + 1)
      expect(seen.at(-1)).toBe(expected)
    }
    await expect(url).toHaveValue(`${base}/old?a=1&b=2`)
    await expect(keys).toHaveCount(2)
    await expect(window.getByTestId('request-discard-button')).toHaveCount(0)
    await send('/old?a=1&b=2')

    // Typing in the first row keeps the focus, although its parameter came from the URL
    await keys.first().click()
    await window.keyboard.press('End')
    await window.keyboard.type('bc', { delay: 30 })
    await expect(url).toHaveValue(`${base}/old?abc=1&b=2`)

    await window.getByTestId('request-editor').or(window.locator('body')).first().getByRole('checkbox').first().uncheck()
    await expect(url).toHaveValue(`${base}/old?b=2`)

    // A typed URL is not rewritten under the cursor
    await url.click()
    await url.fill('')
    await window.keyboard.type(`${base}/users/:id?b=x y&`, { delay: 5 })
    await window.waitForTimeout(300)
    await expect(url).toHaveValue(`${base}/users/:id?b=x y&`)
    await expect(keys).toHaveCount(2)
    await expect(keys.first()).toHaveValue('abc')
    await send('/users/:id?b=x%20y')

    await window.getByLabel('Value of id').fill('7/8')
    await send('/users/7%2F8?b=x%20y')
  })
})
