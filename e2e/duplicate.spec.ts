import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test.describe('Duplicate', () => {
  let collectionId = ''

  test.beforeAll(async ({ window }) => {
    collectionId = await window.evaluate(async () => {
      const { data } = await window.api.folders.create({ name: 'Dup collection' }) as { data: { id: string } }
      for (const name of ['Alpha', 'Omega']) await window.api.requests.create({ folderId: data.id, name })
      return data.id
    })
    await reloadApp(window)
  })

  test.afterAll(({ window }) => window.evaluate(async (id) => {
    await window.api.folders.delete({ id })
    const { data } = await window.api.folders.list() as { data: { id: string; name: string }[] }
    for (const f of data) if (f.name.startsWith('Dup collection')) await window.api.folders.delete({ id: f.id })
  }, collectionId))

  test('Ctrl+D copies the open request with unsaved edits, ready to rename', async ({ window }) => {
    await window.getByRole('treeitem', { name: /Alpha/ }).click()
    await window.getByTestId('url-input').fill('https://edited.example.test')
    await window.keyboard.press('ControlOrMeta+d')
    const name = window.getByTestId('request-name-input')
    await expect(name).toHaveValue('Alpha copy')
    await expect(name).toBeFocused()
    await expect(window.getByTestId('url-input')).toHaveValue('https://edited.example.test')
    await expect(window.getByRole('treeitem', { name: /Alpha|Omega/ })).toHaveText([/^GET\s*Alpha$/, /Alpha copy/, /Omega/])
  })

  test('a collection is copied with its content from the row menu', async ({ window }) => {
    await window.getByRole('button', { name: 'More actions for Dup collection' }).click({ force: true })
    await window.getByRole('menuitem', { name: 'Duplicate' }).click()
    const rename = window.getByPlaceholder('Dup collection copy')
    await expect(rename).toBeFocused()
    await rename.fill('Dup collection two')
    await rename.press('Enter')
    await expect(window.getByRole('treeitem', { name: /Dup collection two/ })).toBeVisible()
    await expect(window.getByRole('treeitem', { name: /Omega/ })).toHaveCount(2)
  })

  test('an environment is copied with its variables', async ({ window }) => {
    await window.evaluate(async () => {
      const { data } = await window.api.environments.create({ name: 'DupEnv' }) as { data: { id: string } }
      await window.api.environments.vars.upsert({ envId: data.id, key: 'HOST', value: 'x.test' })
    })
    await reloadApp(window)
    await window.getByTestId('tab-environments').click()
    await window.getByRole('button', { name: 'Duplicate DupEnv', exact: true }).click({ force: true })
    await expect(window.locator('.drag-region input').first()).toHaveValue('DupEnv copy')
    await expect(window.locator('input[value="HOST"]')).toBeVisible()
    await window.getByTestId('tab-apis').click()
  })
})
