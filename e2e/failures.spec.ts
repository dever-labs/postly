import { test, expect } from './fixtures'
import { reloadApp } from './helpers'

test('a failed request explains what went wrong and leads to the setting', async ({ window }) => {
  await window.evaluate(async () => {
    const { data } = await window.api.folders.create({ name: 'Failures' }) as { data: { id: string } }
    await window.api.requests.create({ folderId: data.id, name: 'Failing request' })
  })
  await reloadApp(window)
  await window.getByRole('treeitem', { name: /Failing request/ }).click()
  const failure = window.getByTestId('response-failure')
  const send = async (url: string) => {
    await window.getByTestId('url-input').fill(url)
    await window.getByTestId('send-button').click()
  }

  await send('http://127.0.0.1:9')
  await expect(failure).toContainText('Could not connect to 127.0.0.1:9. Is the server running?')
  await expect(failure).toContainText('connect ECONNREFUSED')
  await expect(window.getByTestId('response-status')).toHaveCount(0)

  await send('http://localhost:9')
  await expect(failure).toContainText(/Could not connect to \S*:9/)

  await send('https://no-such-host.invalid')
  await expect(failure).toContainText('Could not find the server no-such-host.invalid')
  await failure.getByRole('button', { name: 'Proxy settings' }).click()
  await expect(window.getByRole('dialog')).toContainText('Proxy')
  await window.keyboard.press('Escape')

  await send('{{FAILURE_HOST}}/x')
  await expect(failure).toContainText('{{FAILURE_HOST}} has no value')
  await failure.getByRole('button', { name: 'Define in the environment' }).click()
  await expect(window.getByTestId('tab-environments')).toHaveAttribute('aria-selected', 'true')
  await window.getByTestId('tab-apis').click()
})
