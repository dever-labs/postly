import type { Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { reloadApp } from './helpers'
import { startProtocolServers, type ProtocolServers } from '../src/main/services/__tests__/helpers/mockly-protocols'
import { GREETER_PROTO, startGreeterServer } from '../src/main/services/__tests__/helpers/grpc-server'

/** Creates a request for a protocol, opens it in the editor and returns its name. */
async function openRequest(window: Page, protocol: string, fields: Record<string, unknown>) {
  const name = `${protocol} ${Date.now()}`
  await window.evaluate(async ([requestName, updates]) => {
    const collection = await window.api.collections.create({ name: `${requestName} collection` }) as { data: { id: string } }
    const request = await window.api.requests.create({ folderId: collection.data.id, name: requestName }) as { data: { id: string } }
    await window.api.requests.update({ id: request.data.id, ...updates })
  }, [name, { protocol, ...fields }] as [string, Record<string, unknown>])
  await reloadApp(window)
  await window.getByText(`${name} collection`, { exact: true }).first().click()
  await window.getByText(name, { exact: true }).first().click()
  await expect(window.getByTestId('url-input')).toBeVisible()
}

test.describe('Protocols', () => {
  let servers: ProtocolServers
  let greeter: Awaited<ReturnType<typeof startGreeterServer>>

  test.beforeAll(async ({ window }) => {
    servers = await startProtocolServers()
    greeter = await startGreeterServer()
    await window.evaluate(() => window.api.proxy.set({ mode: 'none', url: '', username: '', password: '', bypass: '' }))
  })

  test.afterAll(async ({ window }) => {
    await window.evaluate(() => window.api.proxy.set({ mode: 'system', url: '', username: '', password: '', bypass: '' }))
    greeter?.stop()
    await servers?.stop()
  })

  test('WebSocket: connect, exchange messages and disconnect', async ({ window }) => {
    await openRequest(window, 'websocket', { url: servers.websocket })
    await window.getByRole('button', { name: 'Connect', exact: true }).click()
    await expect(window.getByText('Connected', { exact: true })).toBeVisible()
    await expect(window.getByText('welcome', { exact: true })).toBeVisible()

    await window.getByPlaceholder('Type a message…').fill('ping')
    await window.getByPlaceholder('Type a message…').press('Enter')
    await expect(window.getByText('ping', { exact: true })).toBeVisible()
    await expect(window.getByText('pong', { exact: true })).toBeVisible()

    await window.getByRole('button', { name: 'Disconnect' }).click()
    await expect(window.getByText('Disconnected', { exact: true })).toBeVisible()
  })

  test('MQTT: subscribe, publish and receive a reply', async ({ window }) => {
    await openRequest(window, 'mqtt', { url: servers.mqtt })
    await window.getByRole('button', { name: 'Connect', exact: true }).first().click()
    await expect(window.getByText('Connected', { exact: true })).toBeVisible()

    await window.getByPlaceholder('topic/# or sensor/+/data').fill('devices/+/ack')
    await window.getByPlaceholder('topic/# or sensor/+/data').press('Enter')
    await expect(window.getByText('devices/+/ack', { exact: true })).toBeVisible()

    await window.getByPlaceholder('topic', { exact: true }).fill('devices/1/command')
    await window.getByPlaceholder('payload').fill('go')
    await window.getByRole('button', { name: 'Publish' }).click()
    await expect(window.getByText('devices/1/ack', { exact: true })).toBeVisible()
    await expect(window.getByText('{"status":"ok"}')).toBeVisible()
  })

  test('gRPC: load a proto, pick a method, and see the response or the error', async ({ window }) => {
    await openRequest(window, 'grpc', { url: greeter.address })
    await window.getByPlaceholder('syntax = "proto3"').fill(GREETER_PROTO)
    await window.getByRole('button', { name: 'Load Proto' }).click()

    // the only service is selected automatically; its methods are offered
    const method = window.locator('select').filter({ hasText: 'SayHello' })
    await method.selectOption('SayHello')
    await window.getByPlaceholder('"name": "world"').fill('{"name":"Ada"}')
    await window.getByRole('button', { name: 'Invoke' }).click()
    await expect(window.getByText('"message": "Hello Ada from nowhere"')).toBeVisible()

    await method.selectOption('Fail')
    await window.getByRole('button', { name: 'Invoke' }).click()
    await expect(window.getByText(/no such greeting/)).toBeVisible()
  })

  test('GraphQL: send a query and show the result', async ({ window }) => {
    await openRequest(window, 'graphql', {
      url: servers.graphql,
      bodyContent: 'query GetUser { user { name } }',
      protocolConfig: JSON.stringify({ operationName: 'GetUser' }),
    })
    await expect(window.getByPlaceholder('Operation name (optional)')).toHaveValue('GetUser')
    await window.getByTestId('url-input').press('Enter')
    await expect(window.getByTestId('response-status')).toContainText('200')
    await expect(window.getByText('Ada').first()).toBeVisible()
  })
})
