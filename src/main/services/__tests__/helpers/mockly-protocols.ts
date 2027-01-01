import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { loadMocklyDriver } from './mockly-driver'

export interface ProtocolServers {
  websocket: string
  mqtt: string
  graphql: string
  stop: () => Promise<void>
}

const canConnect = (port: number) => new Promise<boolean>((resolve) => {
  const socket = net.connect(port, '127.0.0.1')
  socket.once('connect', () => { socket.destroy(); resolve(true) })
  socket.once('error', () => resolve(false))
})

/**
 * Starts Mockly with WebSocket, MQTT and GraphQL mocks. MocklyServer in the Node
 * driver only configures HTTP, so this runs the same binary with its own config.
 *
 * gRPC is left out on purpose: Mockly answers with JSON instead of protobuf, which
 * real gRPC clients can't decode.
 */
export async function startProtocolServers(): Promise<ProtocolServers> {
  const { getBinaryPath, getFreePort, install } = await loadMocklyDriver()
  if (!getBinaryPath()) await install()
  const binary = getBinaryPath()
  if (!binary) throw new Error('Mockly binary not found')

  const ports: number[] = []
  while (ports.length < 4) {
    const port = await getFreePort()
    if (!ports.includes(port)) ports.push(port)
  }
  const [api, websocket, mqtt, graphql] = ports
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postly-mockly-'))
  const configPath = path.join(dir, 'mockly.yaml')
  // JSON is valid YAML
  fs.writeFileSync(configPath, JSON.stringify({
    mockly: { api: { port: api } },
    protocols: {
      websocket: {
        enabled: true, port: websocket,
        mocks: [{ id: 'chat', path: '/chat', on_connect: { send: 'welcome' }, on_message: [{ match: 'ping', respond: 'pong' }] }],
      },
      mqtt: {
        enabled: true, port: mqtt,
        mocks: [{ id: 'command', topic: 'devices/+/command', response: { topic: 'devices/1/ack', payload: '{"status":"ok"}', qos: 0 } }],
      },
      graphql: {
        enabled: true, port: graphql, path: '/graphql',
        mocks: [{ id: 'get-user', operation_type: 'query', operation_name: 'GetUser', response: { user: { name: 'Ada' } } }],
      },
    },
  }))

  const proc = spawn(binary, ['start', '--config', configPath, `--api-port=${api}`], { stdio: ['ignore', 'ignore', 'pipe'] })
  let output = ''
  let exited = false
  proc.stderr.on('data', (chunk: Buffer) => { output += chunk.toString() })
  const closed = new Promise<void>((resolve) => {
    proc.once('error', (err) => { output += err.message; exited = true; resolve() })
    proc.once('exit', () => { exited = true; resolve() })
  })
  const stop = async () => {
    if (!exited) proc.kill()
    await closed
    fs.rmSync(dir, { recursive: true, force: true })
  }

  const deadline = Date.now() + 10_000
  while (!(await Promise.all([websocket, mqtt, graphql].map(canConnect))).every(Boolean)) {
    if (exited || Date.now() > deadline) {
      await stop()
      throw new Error(`Mockly did not start: ${output}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }

  return {
    websocket: `ws://127.0.0.1:${websocket}/chat`,
    mqtt: `mqtt://127.0.0.1:${mqtt}`,
    graphql: `http://127.0.0.1:${graphql}/graphql`,
    stop,
  }
}
