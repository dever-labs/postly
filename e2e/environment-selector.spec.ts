import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test.describe('Environment selector', () => {
  test.beforeAll(async ({ window, server }) => {
    await window.evaluate(async (base) => {
      for (const name of ['Selector dev', 'Selector prod']) {
        const { data } = await window.api.environments.create({ name }) as { data: { id: string } }
        await window.api.environments.vars.upsert({ envId: data.id, key: 'BASE', value: base })
      }
      const folder = await window.api.folders.create({ name: 'Selector collection' }) as { data: { id: string } }
      const request = await window.api.requests.create({ folderId: folder.data.id, name: 'Selector request', method: 'DELETE' }) as { data: { id: string } }
      await window.api.requests.update({ id: request.data.id, url: '{{BASE}}/env-selector' })
    }, server.httpBase)
    await reloadApp(window)
  })

  test.afterAll(({ window }) => window.evaluate(async () => { await window.api.environments.setActive({ id: null }) }))

  test('shows and switches the environment, marks it and asks before changing something in a protected one', async ({ window, server }) => {
    await server.addMock({ id: 'env-selector', request: { method: 'DELETE', path: '/env-selector' }, response: { status: 204 } })
    const selector = window.getByTestId('environment-selector')
    await window.getByRole('treeitem', { name: /Selector request/ }).click()

    // from the keyboard, to an environment
    await window.keyboard.press('ControlOrMeta+e')
    await window.getByRole('menuitemradio', { name: 'Selector prod' }).click()
    await expect(selector).toHaveAccessibleName('Environment: Selector prod')

    // not protected yet: sent right away
    await window.getByTestId('send-button').click()
    await expect(window.getByTestId('response-status')).toContainText('204')

    // mark it
    await selector.click()
    await window.getByRole('menuitem', { name: 'Edit environments' }).click()
    await expect(window.locator('.drag-region input').first()).toHaveValue('Selector prod')
    await window.getByRole('radio', { name: 'red' }).click()
    await window.getByLabel(/Ask before sending/).check()
    await reloadApp(window)
    await window.getByTestId('tab-apis').click()
    await window.getByRole('treeitem', { name: /Selector request/ }).click()
    await expect(selector).toHaveAccessibleName('Environment: Selector prod, protected')

    // cancelling sends nothing
    const dialog = window.getByRole('alertdialog')
    await window.getByTestId('send-button').click()
    await expect(dialog).toContainText('Selector prod')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(window.getByTestId('response-empty')).toBeVisible()
    await window.getByTestId('send-button').click()
    await dialog.getByRole('button', { name: 'Send' }).click()
    await expect(window.getByTestId('response-status')).toContainText('204')
    await expect(dialog).toHaveCount(0)

    // and to none
    await selector.click()
    await window.getByRole('menuitemradio', { name: 'No environment' }).click()
    await expect(selector).toHaveAccessibleName('Environment: No environment')
  })
})
