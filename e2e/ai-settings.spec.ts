import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test('the AI key is saved, replaced per provider and removed without ever coming back to the window', async ({ window }) => {
  const stored = () => window.evaluate(async () => JSON.stringify([await window.api.settings.get({ key: 'ai' }), await window.api.settings.getAll()]))
  const dialog = window.getByRole('dialog')
  const key = dialog.getByLabel('API key', { exact: true })
  const save = () => dialog.getByRole('button', { name: /Save/ }).click()

  await window.getByRole('button', { name: 'Settings', exact: true }).click()
  await dialog.getByText('AI', { exact: true }).first().click()
  await key.fill('sk-e2e-secret')
  await save()
  await expect(key).toHaveValue('')
  await expect(key).toHaveAttribute('placeholder', /A key is saved/)
  expect(await stored()).not.toContain('sk-e2e-secret')
  expect(await stored()).toContain('"hasApiKey":true')

  // another provider needs its own key; going back keeps the saved one
  await dialog.getByRole('button', { name: 'Anthropic' }).click()
  await expect(key).toHaveAttribute('placeholder', /Enter your Anthropic/)
  await dialog.getByRole('button', { name: 'OpenAI' }).click()
  await expect(key).toHaveAttribute('placeholder', /A key is saved/)

  await dialog.getByRole('button', { name: 'Remove saved key' }).click()
  await save()
  await expect.poll(stored).toContain('"hasApiKey":false')
  await window.keyboard.press('Escape')
})

test('the assistant works with another address, shows errors of the provider and can try again', async ({ window }) => {
  let working = false
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/models') { res.end(JSON.stringify({ data: [{ id: 'local-model' }] })); return }
    if (!working) { res.writeHead(404); res.end(JSON.stringify({ error: { message: 'no such model' } })); return }
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello from the local model' } }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const dialog = window.getByRole('dialog')
  try {
    await window.evaluate(async () => { await window.api.folders.create({ name: 'AI collection' }) })
    await reloadApp(window)
    await window.getByRole('button', { name: 'Settings', exact: true }).click()
    await dialog.getByText('AI', { exact: true }).first().click()
    await dialog.getByLabel(/^Address/).fill(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`)
    await dialog.getByRole('button', { name: 'Load models' }).click()
    await expect(dialog.getByRole('status')).toContainText('Models found: 1')
    await expect(dialog.locator('#ai-models option')).toHaveAttribute('value', 'local-model')
    await dialog.getByLabel(/^Model/).fill('local-model')
    await dialog.getByRole('button', { name: /Save/ }).click()
    await expect(dialog.getByRole('button', { name: /Saved/ })).toBeVisible()
    await window.keyboard.press('Escape')

    await window.getByRole('button', { name: 'More actions for AI collection' }).click({ force: true })
    await window.getByRole('menuitem', { name: 'Build with AI' }).click()
    await window.getByPlaceholder('Describe the endpoints you need…').fill('hi')
    await window.keyboard.press('Enter')
    await expect(window.getByRole('alert')).toContainText('404: no such model')
    working = true
    await window.getByRole('button', { name: 'Try again' }).click()
    await expect(window.getByText('Hello from the local model')).toBeVisible()
    await expect(window.getByRole('alert')).toHaveCount(0)
  } finally {
    await window.evaluate(async () => { await window.api.settings.set({ key: 'ai', value: { provider: 'openai', apiKey: '', hasApiKey: false, model: '', baseUrl: '' } }) })
    server.closeAllConnections()
    server.close()
  }
})
