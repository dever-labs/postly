import { contextBridge, ipcRenderer, webFrame } from 'electron'

interface UpdaterEventData {
  type: string
  version?: string
  percent?: number
  error?: string
  manualInstall?: boolean
  url?: string
}

const api = {
  folders: {
    duplicate: (data: { id: string }) => ipcRenderer.invoke('postly:folders:duplicate', data),
    list: () => ipcRenderer.invoke('postly:folders:list'),
    create: (data: { parentId?: string; name: string; source?: string; integrationId?: string }) => ipcRenderer.invoke('postly:folders:create', data),
    delete: (data: { id: string; commitMessage?: string }) => ipcRenderer.invoke('postly:folders:delete', data),
    rename: (data: { id: string; name: string }) => ipcRenderer.invoke('postly:folders:rename', data),
    update: (data: { id: string; name?: string; description?: string; authType?: string; authConfig?: Record<string, string>; sslVerification?: string; networkSettings?: unknown; collapsed?: boolean; parentId?: string | null; sortOrder?: number; hidden?: boolean }) =>
      ipcRenderer.invoke('postly:folders:update', data),
    moveSource: (data: { id: string; source: string }) => ipcRenderer.invoke('postly:folders:move-source', data),
  },
  collections: {
    list: () => ipcRenderer.invoke('postly:folders:list'),
    create: (data: { parentId?: string; name: string; source?: string; integrationId?: string }) => ipcRenderer.invoke('postly:folders:create', data),
    delete: (data: { id: string; commitMessage?: string }) => ipcRenderer.invoke('postly:folders:delete', data),
    rename: (data: { id: string; name: string }) => ipcRenderer.invoke('postly:folders:rename', data),
    update: (data: { id: string; name?: string; description?: string; authType?: string; authConfig?: Record<string, string>; sslVerification?: string; networkSettings?: unknown; collapsed?: boolean; parentId?: string | null; sortOrder?: number; hidden?: boolean }) =>
      ipcRenderer.invoke('postly:folders:update', data),
    moveSource: (data: { id: string; source: string }) => ipcRenderer.invoke('postly:folders:move-source', data),
  },
  groups: {
    create: (data: { collectionId?: string; parentId?: string; name: string; description?: string }) => ipcRenderer.invoke('postly:groups:create', data),
    delete: (data: { id: string }) => ipcRenderer.invoke('postly:groups:delete', data),
    update: (data: { id: string; collapsed?: boolean; hidden?: boolean; name?: string; description?: string; authType?: string; authConfig?: Record<string, string>; sortOrder?: number; collectionId?: string; parentId?: string | null; sslVerification?: string; networkSettings?: unknown }) => ipcRenderer.invoke('postly:groups:update', data),
  },
  requests: {
    list: (data: { folderId: string }) => ipcRenderer.invoke('postly:requests:list', data),
    listAll: () => ipcRenderer.invoke('postly:requests:list-all'),
    get: (data: { id: string }) => ipcRenderer.invoke('postly:requests:get', data),
    create: (data: { folderId: string; name?: string; method?: string }) => ipcRenderer.invoke('postly:requests:create', data),
    update: (data: { id: string; [key: string]: unknown }) => ipcRenderer.invoke('postly:requests:update', data),
    delete: (data: { id: string }) => ipcRenderer.invoke('postly:requests:delete', data),
    duplicate: (data: { id: string }) => ipcRenderer.invoke('postly:requests:duplicate', data),
    restore: (data: { id: string }) => ipcRenderer.invoke('postly:requests:restore', data),
    markDirty: (data: { id: string; isDirty: boolean }) => ipcRenderer.invoke('postly:requests:mark-dirty', data),
  },
  response: {
    save: (data: { bodyId: string }) => ipcRenderer.invoke('postly:response:save', data),
    preview: (data: { bodyId: string }) => ipcRenderer.invoke('postly:response:preview', data),
  },
  http: {
    execute: (request: unknown) => ipcRenderer.invoke('postly:http:execute', request),
    cancel: (data?: { requestId?: string }) => ipcRenderer.invoke('postly:http:cancel', data),
    onStream: (cb: (data: unknown) => void) => {
      const handler = (_: unknown, data: unknown) => cb(data)
      ipcRenderer.on('postly:http:stream', handler)
      return () => ipcRenderer.removeListener('postly:http:stream', handler)
    },
  },
  oauth: {
    configs: {
      list: () => ipcRenderer.invoke('postly:oauth:configs:list'),
      create: (data: unknown) => ipcRenderer.invoke('postly:oauth:configs:create', data),
      delete: (data: { id: string }) => ipcRenderer.invoke('postly:oauth:configs:delete', data),
    },
    authorize: (data: { configId: string }) => ipcRenderer.invoke('postly:oauth:authorize', data),
    getToken: (data: { configId: string }) => ipcRenderer.invoke('postly:oauth:token:get', data),
    clearToken: (data: { configId: string }) => ipcRenderer.invoke('postly:oauth:token:clear', data),
    inline: {
      authorize: (config: unknown) => ipcRenderer.invoke('postly:oauth:inline:authorize', config),
      getToken: (config: unknown) => ipcRenderer.invoke('postly:oauth:inline:token:get', config),
      clearToken: (config: unknown) => ipcRenderer.invoke('postly:oauth:inline:token:clear', config),
    },
  },
  environments: {
    list: () => ipcRenderer.invoke('postly:environments:list'),
    create: (data: { name: string }) => ipcRenderer.invoke('postly:environments:create', data),
    rename: (data: { id: string; name: string }) => ipcRenderer.invoke('postly:environments:rename', data),
    delete: (data: { id: string }) => ipcRenderer.invoke('postly:environments:delete', data),
    duplicate: (data: { id: string }) => ipcRenderer.invoke('postly:environments:duplicate', data),
    update: (data: { id: string; color?: string | null; isProtected?: boolean }) => ipcRenderer.invoke('postly:environments:update', data),
    setActive: (data: { id: string | null }) => ipcRenderer.invoke('postly:environments:set-active', data),
    vars: {
      list: (data: { envId: string }) => ipcRenderer.invoke('postly:env-vars:list', data),
      upsert: (data: { envId: string; key: string; value: string; isSecret?: boolean; id?: string }) => ipcRenderer.invoke('postly:env-vars:upsert', data),
      delete: (data: { id: string }) => ipcRenderer.invoke('postly:env-vars:delete', data),
    },
  },
  backstage: {
    sync: () => ipcRenderer.invoke('postly:backstage:sync'),
    auth: (data: { baseUrl: string; provider: string }) => ipcRenderer.invoke('postly:backstage:auth', data),
    disconnect: () => ipcRenderer.invoke('postly:backstage:disconnect'),
  },
  github: {
    sync: () => ipcRenderer.invoke('postly:github:sync'),
    listBranches: (data: { owner: string; repo: string }) => ipcRenderer.invoke('postly:github:branches:list', data),
    createBranch: (data: { owner: string; repo: string; newBranch: string; fromBranch: string }) => ipcRenderer.invoke('postly:github:branch:create', data),
    commit: (data: unknown) => ipcRenderer.invoke('postly:github:commit', data),
    diff: (data: { requestId: string }) => ipcRenderer.invoke('postly:github:diff', data),
    oauth: (data: { baseUrl: string; clientId: string; clientSecret: string }) => ipcRenderer.invoke('postly:github:oauth', data),
    disconnect: () => ipcRenderer.invoke('postly:github:disconnect'),
  },
  gitlab: {
    sync: () => ipcRenderer.invoke('postly:gitlab:sync'),
    listBranches: (data: { projectId: string }) => ipcRenderer.invoke('postly:gitlab:branches:list', data),
    createBranch: (data: { projectId: string; newBranch: string; fromBranch: string }) => ipcRenderer.invoke('postly:gitlab:branch:create', data),
    commit: (data: unknown) => ipcRenderer.invoke('postly:gitlab:commit', data),
    diff: (data: { requestId: string }) => ipcRenderer.invoke('postly:gitlab:diff', data),
    oauth: (data: { baseUrl: string; clientId: string }) => ipcRenderer.invoke('postly:gitlab:oauth', data),
    disconnect: () => ipcRenderer.invoke('postly:gitlab:disconnect'),
  },
  settings: {
    get: (data: { key: string }) => ipcRenderer.invoke('postly:settings:get', data),
    set: (data: { key: string; value: unknown }) => ipcRenderer.invoke('postly:settings:set', data),
    getAll: () => ipcRenderer.invoke('postly:settings:get-all'),
  },
  variables: {
    list: () => ipcRenderer.invoke('postly:variables:list'),
    set: (data: { scope: 'global' | 'collection'; ownerId?: string; vars: { key: string; value: string; isSecret: boolean }[] }) => ipcRenderer.invoke('postly:variables:set', data),
  },
  cookies: {
    list: () => ipcRenderer.invoke('postly:cookies:list'),
    upsert: (data: { cookie: unknown; previous?: { name: string; domain: string; path: string } }) => ipcRenderer.invoke('postly:cookies:upsert', data),
    delete: (data: { name: string; domain: string; path: string }) => ipcRenderer.invoke('postly:cookies:delete', data),
    clear: (data?: { domain?: string }) => ipcRenderer.invoke('postly:cookies:clear', data),
  },
  certificates: {
    list: () => ipcRenderer.invoke('postly:certificates:list'),
    add: (data: { kind: 'ca' | 'client'; name: string; host?: string; port?: number; certPem?: string; keyPem?: string; pfxBase64?: string; passphrase?: string }) => ipcRenderer.invoke('postly:certificates:add', data),
    delete: (data: { id: string }) => ipcRenderer.invoke('postly:certificates:delete', data),
  },
  history: {
    list: (data?: { search?: string; limit?: number; offset?: number }) => ipcRenderer.invoke('postly:history:list', data),
    get: (data: { id: string }) => ipcRenderer.invoke('postly:history:get', data),
    delete: (data: { id: string }) => ipcRenderer.invoke('postly:history:delete', data),
    clear: () => ipcRenderer.invoke('postly:history:clear'),
  },
  proxy: {
    get: () => ipcRenderer.invoke('postly:proxy:get'),
    set: (data: { mode: string; url: string; username: string; password?: string; bypass: string }) =>
      ipcRenderer.invoke('postly:proxy:set', data),
    test: (data: { url: string }) => ipcRenderer.invoke('postly:proxy:test', data),
  },
  ws: {
    connect: (data: { connectionId: string; url: string; headers?: Record<string, string | string[]>; folderId?: string }) =>
      ipcRenderer.invoke('postly:ws:connect', data),
    send: (data: { connectionId: string; message: string; folderId?: string }) =>
      ipcRenderer.invoke('postly:ws:send', data),
    disconnect: (data: { connectionId: string }) =>
      ipcRenderer.invoke('postly:ws:disconnect', data),
    status: (data: { connectionId: string }) =>
      ipcRenderer.invoke('postly:ws:status', data),
    onEvent: (cb: (data: unknown) => void) => {
      const handler = (_: unknown, data: unknown) => cb(data)
      ipcRenderer.on('postly:ws:event', handler)
      return () => ipcRenderer.removeListener('postly:ws:event', handler)
    },
  },
  grpc: {
    loadProto: (data: { protoContent: string }) =>
      ipcRenderer.invoke('postly:grpc:load-proto', data),
    invoke: (data: {
      serverUrl: string
      protoContent: string
      serviceName: string
      methodName: string
      metadata?: Record<string, string | string[]>
      requestBody: string
      useTls?: boolean
      folderId?: string
    }) => ipcRenderer.invoke('postly:grpc:invoke', data),
  },
  mqtt: {
    connect: (data: {
      connectionId: string
      brokerUrl: string
      clientId?: string
      username?: string
      password?: string
      keepAlive?: number
      cleanSession?: boolean
      folderId?: string
    }) => ipcRenderer.invoke('postly:mqtt:connect', data),
    subscribe: (data: { connectionId: string; topic: string; qos?: 0 | 1 | 2; folderId?: string }) =>
      ipcRenderer.invoke('postly:mqtt:subscribe', data),
    unsubscribe: (data: { connectionId: string; topic: string; folderId?: string }) =>
      ipcRenderer.invoke('postly:mqtt:unsubscribe', data),
    publish: (data: { connectionId: string; topic: string; payload: string; qos?: 0 | 1 | 2; retain?: boolean; folderId?: string }) =>
      ipcRenderer.invoke('postly:mqtt:publish', data),
    disconnect: (data: { connectionId: string }) =>
      ipcRenderer.invoke('postly:mqtt:disconnect', data),
    status: (data: { connectionId: string }) =>
      ipcRenderer.invoke('postly:mqtt:status', data),
    onEvent: (cb: (data: unknown) => void) => {
      const handler = (_: unknown, data: unknown) => cb(data)
      ipcRenderer.on('postly:mqtt:event', handler)
      return () => ipcRenderer.removeListener('postly:mqtt:event', handler)
    },
  },
  integrations: {
    list: () => ipcRenderer.invoke('postly:integrations:list'),
    create: (data: { type: string; name: string; baseUrl: string; clientId?: string; clientSecret?: string; repo?: string; branch?: string }) => ipcRenderer.invoke('postly:integrations:create', data),
    update: (data: { id: string; [key: string]: unknown }) => ipcRenderer.invoke('postly:integrations:update', data),
    delete: (data: { id: string }) => ipcRenderer.invoke('postly:integrations:delete', data),
    connect: (data: { id: string }) => ipcRenderer.invoke('postly:integrations:connect', data),
    disconnect: (data: { id: string }) => ipcRenderer.invoke('postly:integrations:disconnect', data),
    deviceInit: (data: { id: string }) => ipcRenderer.invoke('postly:integrations:device-init', data),
    devicePoll: (data: { id: string }) => ipcRenderer.invoke('postly:integrations:device-poll', data),
  },
  git: {
    currentBranch: (data: { integrationId: string }) => ipcRenderer.invoke('postly:git:current-branch', data),
    listBranches: (data: { integrationId: string }) => ipcRenderer.invoke('postly:git:branches:list', data),
    createBranch: (data: { integrationId: string; newBranch: string; fromBranch: string }) => ipcRenderer.invoke('postly:git:branch:create', data),
    switchBranch: (data: { integrationId: string; branch: string }) => ipcRenderer.invoke('postly:git:branch:switch', data),
    sync: (data: { integrationId: string; collectionId?: string; collectionName?: string }) => ipcRenderer.invoke('postly:git:sync', data),
    diff: (data: { requestId: string }) => ipcRenderer.invoke('postly:git:diff', data),
    commit: (data: { requestId: string; commitMessage: string; branch: string; fromBranch?: string }) => ipcRenderer.invoke('postly:git:commit', data),
    pushCollection: (data: { collectionId: string; commitMessage: string; branch: string }) => ipcRenderer.invoke('postly:git:push-collection', data),
    dirtyRequests: (data: { collectionId: string }) => ipcRenderer.invoke('postly:git:dirty-requests', data),
    import: (data: { integrationId: string; collectionId?: string; collectionName: string }) => ipcRenderer.invoke('postly:git:import', data),
  },
  ai: {
    models: (data: { provider: string; baseUrl?: string; apiKey?: string }) => ipcRenderer.invoke('postly:ai:models', data),
    chat: (data: { requestId: string; messages: unknown[] }) =>
      ipcRenderer.invoke('postly:ai:chat', data),
    cancel: (data: { requestId: string }) => ipcRenderer.invoke('postly:ai:cancel', data),
    onChunk: (cb: (payload: { requestId: string; text: string; done: boolean; error?: string }) => void) => {
      const handler = (_: unknown, payload: unknown) => cb(payload as { requestId: string; text: string; done: boolean; error?: string })
      ipcRenderer.on('postly:ai:chunk', handler)
      return () => ipcRenderer.removeListener('postly:ai:chunk', handler)
    },
  },
  exportImport: {
    export: (data?: { collectionIds?: string[] }) => ipcRenderer.invoke('postly:export', data ?? {}),
    import: () => ipcRenderer.invoke('postly:import'),
    importCollections: (data: { collections: unknown[]; environments?: unknown[] }) => ipcRenderer.invoke('postly:import:collections', data),
    parse: (data: { text: string; sourceUrl?: string }) => ipcRenderer.invoke('postly:import:parse', data),
    parseFolder: (data: { files: Array<{ path: string; text: string }> }) => ipcRenderer.invoke('postly:import:parse-folder', data),
    fetchUrl: (data: { url: string }) => ipcRenderer.invoke('postly:import:fetch-url', data),
  },
  updater: {
    check: () => ipcRenderer.invoke('postly:updater:check'),
    download: () => ipcRenderer.invoke('postly:updater:download'),
    install: () => ipcRenderer.invoke('postly:updater:install'),
    setFeed: (data: { url: string }) => ipcRenderer.invoke('postly:updater:set-feed', data),
    getEnterpriseConfig: () => ipcRenderer.invoke('postly:updater:get-enterprise-config') as Promise<{ data?: { updateUrl?: string }; error?: string }>,
    onEvent: (cb: (event: UpdaterEventData) => void) => {
      const handler = (_: unknown, event: unknown) => cb(event as UpdaterEventData)
      ipcRenderer.on('postly:updater:event', handler)
      return () => ipcRenderer.removeListener('postly:updater:event', handler)
    },
  },
  window: {
    setZoom: (factor: number) => webFrame.setZoomFactor(factor),
    setTheme: (theme: 'dark' | 'light' | 'system') => ipcRenderer.invoke('postly:window:set-theme', theme),
    minimize: () => ipcRenderer.invoke('postly:window:minimize'),
    maximize: () => ipcRenderer.invoke('postly:window:maximize'),
    close: () => ipcRenderer.invoke('postly:window:close'),
    isMaximized: () => ipcRenderer.invoke('postly:window:is-maximized') as Promise<boolean>,
    onMaximizeChange: (cb: (isMaximized: boolean) => void): (() => void) => {
      const handler = (_: unknown, isMaximized: boolean) => cb(isMaximized)
      ipcRenderer.on('postly:window:maximize-change', handler)
      return () => { ipcRenderer.removeListener('postly:window:maximize-change', handler) }
    },
  },
  reorder: (data: { type: 'request' | 'folder' | 'group'; updates: Array<{ id: string; sortOrder: number; newParentId?: string }> }) =>
    ipcRenderer.invoke('postly:reorder', data),
  drafts: {
    request: {
      get: (data: { requestId: string }) => ipcRenderer.invoke('postly:drafts:request:get', data),
      upsert: (data: { requestId: string; method?: string; url?: string; params?: string; headers?: string; bodyType?: string; bodyContent?: string; authType?: string; authConfig?: string; sslVerification?: string; networkSettings?: unknown; protocol?: string; protocolConfig?: string }) =>
        ipcRenderer.invoke('postly:drafts:request:upsert', data),
      delete: (data: { requestId: string }) => ipcRenderer.invoke('postly:drafts:request:delete', data),
    },
    collection: {
      get: (data: { collectionId: string }) => ipcRenderer.invoke('postly:drafts:collection:get', data),
      upsert: (data: { collectionId: string; name?: string; description?: string; authType?: string; authConfig?: string; sslVerification?: string; networkSettings?: unknown }) =>
        ipcRenderer.invoke('postly:drafts:collection:upsert', data),
      delete: (data: { collectionId: string }) => ipcRenderer.invoke('postly:drafts:collection:delete', data),
    },
    group: {
      get: (data: { groupId: string }) => ipcRenderer.invoke('postly:drafts:group:get', data),
      upsert: (data: { groupId: string; name?: string; description?: string; authType?: string; authConfig?: string; sslVerification?: string; networkSettings?: unknown }) =>
        ipcRenderer.invoke('postly:drafts:group:upsert', data),
      delete: (data: { groupId: string }) => ipcRenderer.invoke('postly:drafts:group:delete', data),
    },
    env: {
      get: (data: { envId: string }) => ipcRenderer.invoke('postly:drafts:env:get', data),
      upsert: (data: { envId: string; varsJson: string }) => ipcRenderer.invoke('postly:drafts:env:upsert', data),
      delete: (data: { envId: string }) => ipcRenderer.invoke('postly:drafts:env:delete', data),
    },
  },
  deepLink: {
    /** Fired when a postly:// link was handled; reload sources/collections and open `collectionId` if set. */
    onOpen: (cb: (payload: { collectionId?: string }) => void): (() => void) => {
      const handler = (_: unknown, payload: { collectionId?: string }) => cb(payload ?? {})
      ipcRenderer.on('postly:deep-link:open', handler)
      return () => { ipcRenderer.removeListener('postly:deep-link:open', handler) }
    },
    /** Tells main the renderer is listening; queued links are handled from then on. */
    ready: () => ipcRenderer.invoke('postly:deep-link:ready'),
  },
  platform: process.platform,
  /** Resolves once the main-process database is initialised and ready to serve IPC requests. */
  waitForReady: (): Promise<void> => ipcRenderer.invoke('postly:ready').then(() => undefined),
}

contextBridge.exposeInMainWorld('api', api)

export type ApiType = typeof api
