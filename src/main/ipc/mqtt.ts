import { ipcMain } from 'electron'
import { substitutionFor } from '../services/variable-scopes'
import { tlsSelectionFor } from './certificates'
import { connectMqtt, subscribeMqtt, unsubscribeMqtt, publishMqtt, disconnectMqtt, isMqttConnected } from '../services/mqtt'

export function registerMqttHandlers(): void {
  ipcMain.handle('postly:mqtt:connect', async (event, args: {
    connectionId: string
    brokerUrl: string
    clientId?: string
    username?: string
    password?: string
    keepAlive?: number
    cleanSession?: boolean
    folderId?: string
  }) => {
    try {
      const { sub, requireResolved } = substitutionFor(args.folderId)
      const optional = (text: string | undefined) => (text === undefined ? undefined : sub(text))
      const brokerUrl = sub(args.brokerUrl)
      const credentials = { clientId: optional(args.clientId), username: optional(args.username), password: optional(args.password) }
      requireResolved()
      await connectMqtt(args.connectionId, brokerUrl, {
        ...credentials,
        keepAlive: args.keepAlive,
        cleanSession: args.cleanSession,
      }, event.sender, tlsSelectionFor(brokerUrl).options)
      return { data: { connectionId: args.connectionId } }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:mqtt:subscribe', async (_, args: {
    connectionId: string
    topic: string
    qos?: 0 | 1 | 2
    folderId?: string
  }) => {
    try {
      subscribeMqtt(args.connectionId, substitutionFor(args.folderId).sub(args.topic), args.qos ?? 0)
      return { data: true }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:mqtt:unsubscribe', async (_, args: {
    connectionId: string
    topic: string
    folderId?: string
  }) => {
    try {
      unsubscribeMqtt(args.connectionId, substitutionFor(args.folderId).sub(args.topic))
      return { data: true }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:mqtt:publish', async (_, args: {
    connectionId: string
    topic: string
    payload: string
    qos?: 0 | 1 | 2
    retain?: boolean
    folderId?: string
  }) => {
    try {
      const { sub } = substitutionFor(args.folderId)
      const topic = sub(args.topic)
      const payload = sub(args.payload)
      publishMqtt(args.connectionId, topic, payload, args.qos ?? 0, args.retain ?? false)
      return { data: { topic, payload } }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:mqtt:disconnect', async (_, args: { connectionId: string }) => {
    try {
      disconnectMqtt(args.connectionId)
      return { data: true }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:mqtt:status', async (_, args: { connectionId: string }) => {
    return { data: { connected: isMqttConnected(args.connectionId) } }
  })
}
