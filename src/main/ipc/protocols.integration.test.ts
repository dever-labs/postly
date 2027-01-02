/** WebSocket, MQTT and gRPC through their real IPC handlers, against real servers. */
import { EventEmitter } from 'node:events'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

type Result = { data?: unknown; error?: string }
const handlers = vi.hoisted(() => ({} as Record<string, (event: unknown, args: unknown) => Promise<Result>>))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (event: unknown, args: unknown) => Promise<Result>) => { handlers[channel] = fn } },
}))
const values = vi.hoisted(() => ({ env: {} as Record<string, string>, collection: {} as Record<string, string> }))
vi.mock('../database', () => ({
  queryOne: (sql: string) => (sql.includes('FROM environments') ? { id: 'env', name: 'Dev' } : sql.includes('lineage') ? { id: 'root' } : null),
  queryAll: (sql: string, params: unknown[] = []) =>
    Object.entries(sql.includes('env_vars') ? values.env : params[0] === 'collection' ? values.collection : {}).map(([key, value]) => ({ key, value })),
}))
vi.mock('./certificates', () => ({ tlsSelectionFor: () => ({ options: {} }) }))

import { registerWsHandlers } from './ws'
import { registerMqttHandlers } from './mqtt'
import { registerGrpcHandlers } from './grpc'
import { startProtocolServers, type ProtocolServers } from '../services/__tests__/helpers/mockly-protocols'
import { GREETER_PROTO, startGreeterServer } from '../services/__tests__/helpers/grpc-server'

class FakeSender extends EventEmitter {
  sent: Array<Record<string, unknown>> = []
  isDestroyed() { return false }
  send(_channel: string, payload: Record<string, unknown>) { this.sent.push(payload) }
}

let servers: ProtocolServers
let greeter: Awaited<ReturnType<typeof startGreeterServer>>

beforeAll(async () => {
  registerWsHandlers()
  registerMqttHandlers()
  registerGrpcHandlers()
  servers = await startProtocolServers()
  greeter = await startGreeterServer()
})

afterAll(async () => {
  greeter?.stop()
  await servers?.stop()
})

const invoke = (channel: string, args: unknown, sender = new FakeSender()) => handlers[channel]({ sender }, args)
const connected = async (protocol: 'ws' | 'mqtt', connectionId: string) =>
  ((await invoke(`postly:${protocol}:status`, { connectionId })).data as { connected: boolean }).connected

describe('WebSocket IPC', () => {
  const connectionId = 'ws-1'
  afterEach(() => invoke('postly:ws:disconnect', { connectionId }))

  it('connects, exchanges messages and disconnects', async () => {
    const sender = new FakeSender()
    expect(await invoke('postly:ws:connect', { connectionId, url: servers.websocket }, sender)).toEqual({ data: { connectionId } })
    expect(await connected('ws', connectionId)).toBe(true)
    await vi.waitFor(() => expect(sender.sent).toContainEqual(expect.objectContaining({ type: 'message', data: 'welcome' })))

    expect(await invoke('postly:ws:send', { connectionId, message: 'ping' })).toEqual({ data: { message: 'ping' } })
    await vi.waitFor(() => expect(sender.sent).toContainEqual(expect.objectContaining({ type: 'message', data: 'pong' })))

    expect(await invoke('postly:ws:disconnect', { connectionId })).toEqual({ data: true })
    expect(await connected('ws', connectionId)).toBe(false)
  })

  it('returns errors instead of throwing', async () => {
    expect((await invoke('postly:ws:send', { connectionId: 'missing', message: 'x' })).error).toMatch(/No active WebSocket/)
    expect((await invoke('postly:ws:connect', { connectionId, url: servers.websocket.replace('/chat', '/nope') })).error).toBeTruthy()
    expect(await connected('ws', connectionId)).toBe(false)
  })
})

describe('MQTT IPC', () => {
  const connectionId = 'mqtt-1'
  afterEach(() => invoke('postly:mqtt:disconnect', { connectionId }))

  it('connects, receives messages for a subscription, and stops after unsubscribing', async () => {
    const sender = new FakeSender()
    const acks = () => sender.sent.filter((e) => e.topic === 'devices/1/ack').length
    const own = () => sender.sent.filter((e) => e.topic === 'sentinel').length
    expect(await invoke('postly:mqtt:connect', { connectionId, brokerUrl: servers.mqtt }, sender)).toEqual({ data: { connectionId } })
    expect(await connected('mqtt', connectionId)).toBe(true)

    expect(await invoke('postly:mqtt:subscribe', { connectionId, topic: 'devices/+/ack' })).toEqual({ data: true })
    expect(await invoke('postly:mqtt:subscribe', { connectionId, topic: 'sentinel' })).toEqual({ data: true })
    expect(await invoke('postly:mqtt:publish', { connectionId, topic: 'devices/1/command', payload: 'go' })).toEqual({ data: { topic: 'devices/1/command', payload: 'go' } })
    await vi.waitFor(() => expect(acks()).toBe(1))
    expect(JSON.stringify(sender.sent)).toContain('status')

    expect(await invoke('postly:mqtt:unsubscribe', { connectionId, topic: 'devices/+/ack' })).toEqual({ data: true })
    await invoke('postly:mqtt:publish', { connectionId, topic: 'devices/1/command', payload: 'again' })
    await invoke('postly:mqtt:publish', { connectionId, topic: 'sentinel', payload: 'done' })
    await vi.waitFor(() => expect(own()).toBe(1))
    expect(acks()).toBe(1)

    expect(await invoke('postly:mqtt:disconnect', { connectionId })).toEqual({ data: true })
    expect(await connected('mqtt', connectionId)).toBe(false)
  })

  it('returns errors for operations without a connection', async () => {
    for (const op of ['subscribe', 'unsubscribe', 'publish']) {
      expect((await invoke(`postly:mqtt:${op}`, { connectionId: 'missing', topic: 't', payload: '' })).error).toBeTruthy()
    }
  })
})

describe('gRPC IPC', () => {
  const call = (methodName: string, extra: Record<string, unknown> = {}) => invoke('postly:grpc:invoke', {
    serverUrl: greeter.address, protoContent: GREETER_PROTO, serviceName: 'demo.Greeter', methodName, requestBody: '{"name":"Ada"}', ...extra,
  })

  it('lists the services in a proto file', async () => {
    const { data } = await invoke('postly:grpc:load-proto', { protoContent: GREETER_PROTO })
    expect(data).toEqual({ 'demo.Greeter': [
      { name: 'SayHello', requestStream: false, responseStream: false },
      { name: 'CountTo', requestStream: false, responseStream: true },
      { name: 'Fail', requestStream: false, responseStream: false },
    ] })
    expect((await invoke('postly:grpc:load-proto', { protoContent: 'not a proto' })).error).toBeTruthy()
  })

  it('invokes a unary method with metadata', async () => {
    expect((await call('SayHello', { metadata: { 'x-tenant': 'acme' } })).data).toEqual({ message: 'Hello Ada from acme' })
  })

  it('collects a server stream', async () => {
    expect((await call('CountTo')).data).toEqual([{ message: 'one' }, { message: 'two' }])
  })

  it('reports the status of a failed call', async () => {
    expect((await call('Fail')).error).toMatch(/5.*no such greeting/)
  })
})

describe('variables', () => {
  const folderId = 'folder'
  afterEach(() => { values.env = {}; values.collection = {} })

  it('are resolved in WebSocket addresses, headers and messages', async () => {
    const sender = new FakeSender()
    const url = new URL(servers.websocket)
    values.env = { HOST: url.host, WORD: 'ping' }
    values.collection = { PATH: url.pathname.slice(1), HOST: 'overridden.invalid' }
    const args = { connectionId: 'ws-vars', folderId }
    expect(await invoke('postly:ws:connect', { ...args, url: 'ws://{{HOST}}/{{PATH}}', headers: { 'X-Word': ['{{WORD}}', 'b'] } }, sender)).toEqual({ data: { connectionId: 'ws-vars' } })
    expect(await invoke('postly:ws:send', { ...args, message: '{{WORD}}' })).toEqual({ data: { message: 'ping' } })
    await vi.waitFor(() => expect(sender.sent).toContainEqual(expect.objectContaining({ type: 'message', data: 'pong' })))
    await invoke('postly:ws:disconnect', args)
  })

  it('are resolved in MQTT addresses, topics and payloads', async () => {
    const sender = new FakeSender()
    values.env = { BROKER: servers.mqtt, DEVICE: '1' }
    const args = { connectionId: 'mqtt-vars', folderId }
    expect((await invoke('postly:mqtt:connect', { ...args, brokerUrl: '{{BROKER}}', username: 'user-{{DEVICE}}' }, sender)).error).toBeUndefined()
    await invoke('postly:mqtt:subscribe', { ...args, topic: 'devices/{{DEVICE}}/echo' })
    expect(await invoke('postly:mqtt:publish', { ...args, topic: 'devices/{{DEVICE}}/echo', payload: 'from {{DEVICE}}' })).toEqual({ data: { topic: 'devices/1/echo', payload: 'from 1' } })
    await vi.waitFor(() => expect(sender.sent).toContainEqual(expect.objectContaining({ topic: 'devices/1/echo', payload: 'from 1' })))
    await invoke('postly:mqtt:disconnect', args)
  })

  it('are resolved in gRPC addresses, metadata and bodies', async () => {
    values.env = { ADDRESS: greeter.address, NAME: 'Ada', TENANT: 'acme' }
    const { data } = await invoke('postly:grpc:invoke', {
      folderId, serverUrl: '{{ADDRESS}}', protoContent: GREETER_PROTO, serviceName: 'demo.Greeter', methodName: 'SayHello',
      metadata: { 'x-tenant': '{{TENANT}}' }, requestBody: '{"name":"{{NAME}}"}',
    })
    expect(data).toEqual({ message: 'Hello Ada from acme' })
  })

  it('are named when they have no value, before connecting', async () => {
    const message = /No value for \{\{NOPE\}\}/
    expect((await invoke('postly:ws:connect', { connectionId: 'x', url: 'ws://{{NOPE}}/' })).error).toMatch(message)
    expect((await invoke('postly:mqtt:connect', { connectionId: 'x', brokerUrl: 'mqtt://{{NOPE}}' })).error).toMatch(message)
    expect((await invoke('postly:grpc:invoke', { serverUrl: '{{NOPE}}', protoContent: GREETER_PROTO, serviceName: 'demo.Greeter', methodName: 'SayHello', requestBody: '{}' })).error).toMatch(message)
  })
})
