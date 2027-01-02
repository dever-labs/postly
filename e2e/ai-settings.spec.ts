import { test, expect } from './fixtures'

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
