import { ipcMain } from 'electron'
import type { HeaderValues } from '../../shared/http-fields'
import { substituteRecord } from '../services/request-variables'
import { substitutionFor } from '../services/variable-scopes'
import { tlsSelectionFor } from './certificates'
import { loadProtoContent, invokeGrpc } from '../services/grpc'

export function registerGrpcHandlers(): void {
  ipcMain.handle('postly:grpc:load-proto', async (_, args: { protoContent: string }) => {
    try {
      const services = await loadProtoContent(args.protoContent)
      return { data: services }
    } catch (err) {
      return { error: String(err) }
    }
  })

  ipcMain.handle('postly:grpc:invoke', async (_, args: {
    serverUrl: string
    protoContent: string
    serviceName: string
    methodName: string
    metadata?: HeaderValues
    requestBody: string
    useTls?: boolean
    folderId?: string
  }) => {
    try {
      const { sub, requireResolved } = substitutionFor(args.folderId)
      const serverUrl = sub(args.serverUrl)
      const metadata = substituteRecord(args.metadata, sub)
      requireResolved()
      const result = await invokeGrpc({
        serverUrl,
        protoContent: args.protoContent,
        serviceName: args.serviceName,
        methodName: args.methodName,
        metadata,
        requestBody: sub(args.requestBody),
        useTls: args.useTls ?? false,
        tls: args.useTls ? tlsSelectionFor(`https://${serverUrl}`).options : undefined,
      })
      return result.error ? { error: result.error, duration: result.duration } : { data: result.data, duration: result.duration }
    } catch (err) {
      return { error: String(err) }
    }
  })
}
