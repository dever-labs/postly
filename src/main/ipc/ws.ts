import { ipcMain } from 'electron'
import type { HeaderValues } from '../../shared/http-fields'
import { substituteRecord } from '../services/request-variables'
import { substitutionFor } from '../services/variable-scopes'
import { tlsSelectionFor } from './certificates'
import { connectWebSocket, sendWebSocketMessage, disconnectWebSocket, isWebSocketConnected } from '../services/ws'

export function registerWsHandlers(): void {
  ipcMain.handle('postly:ws:connect', async (event, args: {
    connectionId: string
    url: string
    headers?: HeaderValues
    folderId?: string
  }) => {
    try {
      const { sub, requireResolved } = substitutionFor(args.folderId)
      const url = sub(args.url)
      const headers = substituteRecord(args.headers, sub)
      requireResolved()
      await connectWebSocket(args.connectionId, url, headers, event.sender, tlsSelectionFor(url).options)
      return { data: { connectionId: args.connectionId } }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:ws:send', async (_, args: { connectionId: string; message: string; folderId?: string }) => {
    try {
      const message = substitutionFor(args.folderId).sub(args.message)
      sendWebSocketMessage(args.connectionId, message)
      return { data: { message } }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:ws:disconnect', async (_, args: { connectionId: string }) => {
    try {
      disconnectWebSocket(args.connectionId)
      return { data: true }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:ws:status', async (_, args: { connectionId: string }) => {
    return { data: { connected: isWebSocketConnected(args.connectionId) } }
  })
}
