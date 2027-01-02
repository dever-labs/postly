import { registerCollectionHandlers } from './collections'
import { registerDuplicateHandlers } from './duplicate'
import { registerRequestHandlers } from './requests'
import { registerHttpHandlers } from './http'
import { registerResponseHandlers } from './response'
import { registerOAuthHandlers } from './oauth'
import { registerEnvironmentHandlers } from './environments'
import { registerBackstageHandlers } from './backstage'
import { registerGitHubHandlers } from './github'
import { registerGitLabHandlers } from './gitlab'
import { registerGitHandlers } from './git'
import { registerSettingsHandlers } from './settings'
import { registerProxyHandlers } from './proxy'
import { registerHistoryHandlers } from './history'
import { registerCookieHandlers } from './cookies'
import { registerCertificateHandlers } from './certificates'
import { registerVariableHandlers } from './variables'
import { registerIntegrationHandlers } from './integrations'
import { registerWsHandlers } from './ws'
import { registerGrpcHandlers } from './grpc'
import { registerMqttHandlers } from './mqtt'
import { registerAiHandlers } from './ai'
import { registerExportImportHandlers } from './export-import'
import { registerDraftHandlers } from './drafts'
import { registerWindowHandlers } from './window'
import { registerUpdaterHandlers } from './updater'
import { installIpcSenderGuard } from './sender-guard'

export { attachWindowEvents } from './window'

export function registerAllIpcHandlers(): void {
  installIpcSenderGuard()
  registerCollectionHandlers()
  registerRequestHandlers()
  registerDuplicateHandlers()
  registerHttpHandlers()
  registerResponseHandlers()
  registerOAuthHandlers()
  registerEnvironmentHandlers()
  registerBackstageHandlers()
  registerGitHubHandlers()
  registerGitLabHandlers()
  registerGitHandlers()
  registerSettingsHandlers()
  registerProxyHandlers()
  registerHistoryHandlers()
  registerCookieHandlers()
  registerCertificateHandlers()
  registerVariableHandlers()
  registerIntegrationHandlers()
  registerWsHandlers()
  registerGrpcHandlers()
  registerMqttHandlers()
  registerAiHandlers()
  registerExportImportHandlers()
  registerDraftHandlers()
  registerWindowHandlers()
  registerUpdaterHandlers()
}
