import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test.describe('Deleting', () => {
  let collectionId = ''

  test.beforeAll(async ({ window }) => {
    collectionId = await window.evaluate(async () => {
      const create = async (parentId: string | undefined, name: string) =>
        (await window.api.folders.create({ parentId, name }) as { data: { id: string } }).data.id
      const collection = await create(undefined, 'Delete tests')
      for (const name of ['First', 'Second']) await window.api.requests.create({ folderId: collection, name })
      const folder = await create(collection, 'Full folder')
      await window.api.requests.create({ folderId: await create(folder, 'Inner folder'), name: 'Nested' })
      await create(collection, 'Empty folder')
      return collection
    })
    await reloadApp(window)
  })

  test.afterAll(({ window }) => window.evaluate((id) => window.api.folders.delete({ id }), collectionId))

  test('a deleted request can be brought back with its unsaved edits', async ({ window }) => {
    const row = window.getByRole('treeitem', { name: /First/ })
    await row.click()
    await window.getByTestId('url-input').fill('https://unsaved.example.test')
    await expect(window.getByTestId('request-discard-button')).toBeVisible()
    await window.getByRole('button', { name: 'More actions for First' }).click({ force: true })
    await window.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(row).toHaveCount(0)
    await expect(window.getByTestId('url-input')).toHaveCount(0)

    const message = window.getByRole('status').filter({ hasText: "Deleted 'First'" })
    await message.getByRole('button', { name: 'Undo' }).click()
    await expect(row).toBeVisible()
    await expect(window.getByTestId('url-input')).toHaveValue('https://unsaved.example.test')
    await expect(message).toHaveCount(0)
    await reloadApp(window)
    await expect(row).toBeVisible()
  })

  test('a folder with content asks first, an empty one does not', async ({ window }) => {
    const remove = async (name: string) => {
      await window.getByRole('button', { name: `More actions for ${name}` }).click({ force: true })
      await window.getByRole('menuitem', { name: 'Delete' }).click()
    }
    const dialog = window.getByRole('alertdialog')

    await remove('Empty folder')
    await expect(window.getByText('Empty folder', { exact: true })).toHaveCount(0)
    await expect(dialog).toHaveCount(0)

    await remove('Full folder')
    await expect(dialog).toContainText('1 request and 1 folder')
    await window.keyboard.press('Escape')
    await expect(window.getByText('Full folder', { exact: true })).toBeVisible()

    await remove('Full folder')
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await expect(window.getByText('Full folder', { exact: true })).toHaveCount(0)
  })
})
