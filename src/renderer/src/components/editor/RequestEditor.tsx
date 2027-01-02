import { ArrowLeft, ArrowRight, Columns2, Rows2, Save, ChevronRight, HardDrive, GitFork, GitBranch, Box, FolderOpen, Folder } from 'lucide-react'
import { withShortcut } from '@/lib/shortcutHint'
import React, { Suspense, lazy, useCallback, useMemo } from 'react'
import type { HttpMethod, BodyType, AuthType, SslVerification, ProtocolType, KeyValuePair, NetworkSettings } from '@/types'
import { EnvironmentSelector } from '@/components/environments/EnvironmentSelector'
import { MethodSelector } from '@/components/editor/MethodSelector'
import { UrlBar } from '@/components/editor/UrlBar'
import { CurlCopyMenu } from '@/components/editor/CurlCopyMenu'
import { NoRequest } from '@/components/editor/NoRequest'
import { importCurlIntoActive } from '@/lib/curlActions'
import { looksLikeCurl } from '@/lib/curl'
import { SendButton } from '@/components/editor/SendButton'
import { ProtocolSelector } from '@/components/editor/ProtocolSelector'
import { WebSocketView } from '@/components/editor/WebSocketView'
import { GrpcView } from '@/components/editor/GrpcView'
import { MqttView } from '@/components/editor/MqttView'
import { ParamsTab } from '@/components/editor/tabs/ParamsTab'
import { HeadersTab } from '@/components/editor/tabs/HeadersTab'
import { AuthTab } from '@/components/editor/tabs/AuthTab'
import { ExtractTab } from '@/components/editor/tabs/ExtractTab'
import { allParams, applyParamsEdit, applyUrlEdit, displayUrl, parsePathParams, pathParamNames, PATH_PARAMS_KEY } from '../../../../shared/request-url'
import { EXTRACT_RULES_KEY, parseRules } from '../../../../shared/extract'
import { SslEditor } from '@/components/editor/SslEditor'
import { GRID, NetworkEditor } from '@/components/editor/NetworkEditor'
import { useInheritedAuth } from '@/components/editor/useInheritedAuth'
import { useInheritedNetwork } from '@/components/editor/useInheritedNetwork'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs'
import { SplitPane } from '@/components/layout/SplitPane'
import { useRequestsStore, isScratchId } from '@/store/requests'
import { useNavigationStore } from '@/store/navigation'
import { useShortcut } from '@/hooks/useShortcuts'
import { useCollectionsStore } from '@/store/collections'
import { useIntegrationsStore } from '@/store/integrations'
import { useUIStore } from '@/store/ui'

// Monaco-backed tabs are loaded on demand so the editor bundle stays out of startup.
const BodyTab = lazy(() => import('@/components/editor/tabs/BodyTab').then((m) => ({ default: m.BodyTab })))
const GraphQLTab = lazy(() => import('@/components/editor/tabs/GraphQLTab').then((m) => ({ default: m.GraphQLTab })))

function BreadcrumbItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  onClick?: () => void
}) {
  return onClick ? (
    <button
      onClick={onClick}
      className="no-drag flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-th-text-faint hover:bg-th-surface-hover hover:text-th-text-secondary focus:outline-hidden"
    >
      {icon}
      <span>{label}</span>
    </button>
  ) : (
    <span className="flex items-center gap-1 px-1.5 py-0.5 text-th-text-subtle">
      {icon}
      <span>{label}</span>
    </span>
  )
}

/** Read a protocolConfig key, returning '' if missing */
function pcGet(config: Record<string, string>, key: string): string {
  return config[key] ?? ''
}

/** Protocols whose URL shares its query with the Params rows. */
const hasQuery = (protocol: string | undefined): boolean => !protocol || protocol === 'http' || protocol === 'graphql'

export function RequestEditor({ response }: { response?: React.ReactNode }) {
  const editingRequest = useRequestsStore((state) => state.editingRequest)
  const isLoading = useRequestsStore((state) => state.isLoading)
  const updateField = useRequestsStore((state) => state.updateField)
  const sendRequest = useRequestsStore((state) => state.sendRequest)
  const cancelRequest = useRequestsStore((state) => state.cancelRequest)
  const saveRequest = useRequestsStore((state) => state.saveRequest)
  const discardDraft = useRequestsStore((state) => state.discardDraft)
  const folders = useCollectionsStore((s) => s.folders)
  const inheritedNetwork = useInheritedNetwork(editingRequest?.folderId)
  const inheritedAuth = useInheritedAuth(editingRequest?.folderId)
  const integrations = useIntegrationsStore((s) => s.integrations)
  const selectItem = useUIStore((state) => state.selectItem)
  const sideBySide = useUIStore((s) => s.editorLayout === 'side')
  const toggleEditorLayout = useUIStore((s) => s.toggleEditorLayout)
  const openGitAction = useUIStore((s) => s.openGitAction)
  const { go } = useNavigationStore.getState()
  const requestIds = useCollectionsStore((s) => s.requests)
  const stack = useNavigationStore((s) => s.stack)
  const navIndex = useNavigationStore((s) => s.index)
  const alive = (id: string) => requestIds.some((r) => r.id === id)
  const activeId = useRequestsStore((s) => s.activeRequestId)
  const canGoBack = stack.slice(0, activeId !== stack[navIndex] ? navIndex + 1 : navIndex).some(alive)
  const canGoForward = stack.slice(navIndex + 1).some(alive)

  // no per-request title state needed — input is always rendered

  const breadcrumb = useMemo(() => {
    if (!editingRequest) return null
    const folder = folders.find((item) => item.id === editingRequest.folderId)
    let collection = folder
    while (collection?.parentId) {
      collection = folders.find((item) => item.id === collection?.parentId)
    }
    const isRootRequest = folder && collection && folder.id === collection.id
    const integration = collection?.integrationId
      ? integrations.find((i) => i.id === collection.integrationId)
      : null
    const sourceLabel = integration ? integration.name : 'Local'
    const sourceType = collection?.source ?? 'local'
    return { folder, collection, integration, sourceLabel, sourceType, isRootRequest }
  }, [editingRequest, folders, integrations])

  const sourceIcon = (type: string) => {
    if (type === 'github') return <GitFork className="h-3 w-3" />
    if (type === 'gitlab') return <GitBranch className="h-3 w-3" />
    if (type === 'backstage') return <Box className="h-3 w-3" />
    return <HardDrive className="h-3 w-3" />
  }

  const triggerGitSave = () => {
    if (!editingRequest || !breadcrumb?.collection) return
    const isGit = ['git', 'github', 'gitlab'].includes(breadcrumb.sourceType)
    if (isGit) {
      openGitAction({
        type: 'push',
        collectionId: breadcrumb.collection.id,
        title: `Updated '${editingRequest.name}'`,
        subtitle: breadcrumb.collection.name,
      })
    }
  }

  // Ctrl/Cmd+S. The key itself is bound in lib/shortcuts.ts; the dispatcher only calls this.
  useShortcut('save', () => {
    if (!editingRequest || breadcrumb?.sourceType === 'backstage' || isScratchId(editingRequest.id)) return true
    void saveRequest().then(() => triggerGitSave())
    return true
  })

  // Stable callbacks for tab components — must be before early return (Rules of Hooks)
  const onParamsChange = useCallback((rows: KeyValuePair[]) => {
    const { editingRequest: request, updateFields } = useRequestsStore.getState()
    if (!request) return
    const { url, params } = applyParamsEdit(rows, request.url)
    updateFields({ params, ...(url !== request.url && { url }) })
  }, [])
  const onUrlChange = useCallback((text: string) => {
    const { editingRequest: request, updateFields } = useRequestsStore.getState()
    if (!request) return
    if (!hasQuery(request.protocol)) { updateFields({ url: text }); return }
    const { url, params } = applyUrlEdit(text, request.url, request.params)
    updateFields({ url, ...(params !== request.params && { params }) })
  }, [])
  const url = editingRequest?.url ?? ''
  const params = editingRequest?.params
  const shownParams = useMemo(() => allParams(url, params ?? []), [url, params])
  const onHeadersChange = useCallback((h: KeyValuePair[]) => updateField('headers', h), [updateField])
  const onBodyTypeChange = useCallback((t: BodyType) => updateField('bodyType', t), [updateField])
  const onBodyContentChange = useCallback((c: string) => updateField('bodyContent', c), [updateField])
  const onAuthTypeChange = useCallback((t: AuthType) => updateField('authType', t), [updateField])
  const onAuthConfigChange = useCallback((c: Record<string, string>) => updateField('authConfig', c), [updateField])
  const onSslChange = useCallback((v: SslVerification) => updateField('sslVerification', v), [updateField])
  const onNetworkChange = useCallback((v: NetworkSettings | undefined) => updateField('networkSettings', v), [updateField])

  const editorTab = useUIStore((s) => s.editorTab)
  const setEditorTab = useUIStore((s) => s.setEditorTab)

  if (!editingRequest) return <NoRequest />

  const protocol = (editingRequest.protocol ?? 'http') as ProtocolType
  const pc = editingRequest.protocolConfig ?? {}
  // The tab stays selected between requests, unless the other protocol does not have it
  const shownTab = protocol === 'graphql'
    ? (['params', 'body'].includes(editorTab) ? 'query' : editorTab)
    : (editorTab === 'query' ? 'params' : editorTab)

  // updatePc depends on `pc` which is derived after the early return — keep as regular function
  // (it's only called on explicit user gestures, so inline re-creation is fine here)
  const updatePc = (key: string, value: string) => {
    updateField('protocolConfig', { ...pc, [key]: value })
  }

  const metadataFromPc = (): KeyValuePair[] => {
    try { return JSON.parse(pc.metadata ?? '[]') } catch { return [] }
  }

  return (
    <div className="flex h-full flex-col bg-th-bg">
      {/* Breadcrumb + request name — drag-region; pt-8 gives 32px drag
          target above content. Only interactive buttons are no-drag. */}
      <div className="drag-region flex flex-col gap-2 border-b border-th-border px-4 pt-8 pb-3">
        <div className="no-drag flex items-center gap-1">
          <button
            data-testid="nav-back"
            onClick={() => go(-1)}
            disabled={!canGoBack}
            title={withShortcut('Back', 'back')}
            aria-label="Back"
            className="rounded-sm p-1 text-th-text-subtle hover:bg-th-surface-raised hover:text-th-text-primary disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            data-testid="nav-forward"
            onClick={() => go(1)}
            disabled={!canGoForward}
            title={withShortcut('Forward', 'forward')}
            aria-label="Forward"
            className="rounded-sm p-1 text-th-text-subtle hover:bg-th-surface-raised hover:text-th-text-primary disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            data-testid="layout-toggle"
            onClick={toggleEditorLayout}
            title={sideBySide ? 'Show the response below the request' : 'Show the response beside the request'}
            aria-label={sideBySide ? 'Show the response below the request' : 'Show the response beside the request'}
            className="ml-1 rounded-sm p-1 text-th-text-subtle hover:bg-th-surface-raised hover:text-th-text-primary"
          >
            {sideBySide ? <Rows2 className="h-3.5 w-3.5" /> : <Columns2 className="h-3.5 w-3.5" />}
          </button>
        </div>
        {breadcrumb && (
          <div className="inline-flex items-center gap-1.5 text-xs flex-wrap">
            <BreadcrumbItem icon={sourceIcon(breadcrumb.sourceType)} label={breadcrumb.sourceLabel} />
            {breadcrumb.collection && (
              <>
                <ChevronRight className="h-3 w-3 shrink-0 text-th-text-faint" />
                <BreadcrumbItem
                  icon={<FolderOpen className="h-3 w-3" />}
                  label={breadcrumb.collection.name}
                  onClick={() => selectItem('collection', breadcrumb.collection?.id ?? '')}
                />
              </>
            )}
            {breadcrumb.folder && !breadcrumb.isRootRequest && (
              <>
                <ChevronRight className="h-3 w-3 shrink-0 text-th-text-faint" />
                <BreadcrumbItem
                  icon={<Folder className="h-3 w-3" />}
                  label={breadcrumb.folder.name}
                  onClick={() => selectItem('group', breadcrumb.folder?.id ?? '')}
                />
              </>
            )}
          </div>
        )}
        <div className="no-drag flex items-center gap-3">
          <input
            className="-ml-1.5 min-w-0 flex-1 cursor-text rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-medium text-th-text-primary placeholder:text-th-text-faint outline-hidden transition-colors hover:border-th-border hover:bg-th-surface-hover focus:border-th-border-strong focus:bg-th-surface"
            data-testid="request-name-input"
            placeholder="Request name"
            value={editingRequest.name}
            onChange={(e) => updateField('name', e.target.value)}
          />
          <EnvironmentSelector />
        </div>
      </div>

      {isScratchId(editingRequest.id) && (
        <div data-testid="history-banner" className="no-drag border-b border-th-border bg-th-surface-raised px-4 py-1 text-xs text-th-text-subtle">
          Reopened from history — this request is not saved to a collection.
        </div>
      )}

      {/* Protocol selector + URL bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-th-border px-3 py-2">
        <ProtocolSelector
          value={protocol}
          onChange={(p) => {
            updateField('protocol', p)
          }}
        />
        {protocol === 'http' && (
          <MethodSelector
            value={editingRequest.method as HttpMethod}
            onChange={(m) => updateField('method', m)}
          />
        )}
        <UrlBar
          onPasteText={(text) => (looksLikeCurl(text) ? importCurlIntoActive(text) : false)}
          value={hasQuery(protocol) ? displayUrl(url, editingRequest.params) : url}
          onChange={onUrlChange}
          onSend={hasQuery(protocol) ? sendRequest : undefined}
          isLoading={isLoading}
        />
        {(protocol === 'http' || protocol === 'graphql') && (
          <SendButton onClick={sendRequest} onCancel={cancelRequest} isLoading={isLoading} />
        )}
        {(protocol === 'http' || protocol === 'graphql') && <CurlCopyMenu />}
        {breadcrumb?.sourceType !== 'backstage' && !isScratchId(editingRequest.id) && (
          <>
            <button
              onClick={async () => {
                await saveRequest()
                triggerGitSave()
              }}
              data-testid="request-save-button"
              className={`rounded-sm p-1.5 hover:bg-th-surface-raised focus:outline-hidden ${editingRequest.isDirty ? 'text-amber-400 light:text-amber-800 hover:text-amber-300' : 'text-th-text-subtle hover:text-th-text-secondary'}`}
              title={withShortcut(editingRequest.isDirty ? 'Unsaved changes — click to save' : 'Save', 'save')}
            >
              <Save className="h-4 w-4" />
            </button>
            {editingRequest.isDirty && (
              <button
                onClick={discardDraft}
                data-testid="request-discard-button"
                className="rounded-sm px-2 py-1 text-xs text-th-text-subtle hover:bg-th-surface-raised hover:text-th-text-primary focus:outline-hidden"
                title="Discard unsaved changes"
              >
                Discard
              </button>
            )}
          </>
        )}
      </div>

      {/* gRPC URL validation */}
      {protocol === 'grpc' && /^https?:\/\//i.test(editingRequest.url) && (
        <div className="mx-3 mt-2 rounded-sm border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-600">
          gRPC expects <span className="font-mono">host:port</span> — remove the{' '}
          <span className="font-mono">
            {editingRequest.url.match(/^https?:\/\//i)?.[0]}
          </span>{' '}
          prefix (e.g.{' '}
          <span className="font-mono">{editingRequest.url.replace(/^https?:\/\//i, '')}</span>)
        </div>
      )}

      {/* Protocol-specific content area */}
      <SplitPane second={response} first={<div className="h-full overflow-hidden">
        {protocol === 'websocket' && (
          <WebSocketView
            folderId={editingRequest.folderId}
            url={editingRequest.url}
            headers={editingRequest.headers}
            onHeadersChange={(h) => updateField('headers', h)}
          />
        )}

        {protocol === 'grpc' && (
          <GrpcView
            folderId={editingRequest.folderId}
            serverUrl={editingRequest.url}
            protoContent={pcGet(pc, 'protoContent')}
            serviceName={pcGet(pc, 'service')}
            methodName={pcGet(pc, 'method')}
            requestBody={editingRequest.bodyContent}
            metadata={metadataFromPc()}
            useTls={pcGet(pc, 'useTls') === 'true'}
            onProtoChange={(v) => updatePc('protoContent', v)}
            onServiceChange={(v) => updatePc('service', v)}
            onMethodChange={(v) => updatePc('method', v)}
            onRequestBodyChange={(v) => updateField('bodyContent', v)}
            onMetadataChange={(v) => updatePc('metadata', JSON.stringify(v))}
            onUseTlsChange={(v) => updatePc('useTls', v ? 'true' : 'false')}
          />
        )}

        {protocol === 'mqtt' && (
          <MqttView
            folderId={editingRequest.folderId}
            brokerUrl={editingRequest.url}
            clientId={pcGet(pc, 'clientId')}
            username={pcGet(pc, 'username')}
            password={pcGet(pc, 'password')}
            keepAlive={pcGet(pc, 'keepAlive')}
            cleanSession={pcGet(pc, 'cleanSession')}
            subscriptions={pcGet(pc, 'subscriptions')}
            onConfigChange={(key, value) => updatePc(key, value)}
          />
        )}

        {(protocol === 'http' || protocol === 'graphql') && (
          <Tabs value={shownTab} onValueChange={setEditorTab} className="flex h-full flex-col">
            <TabsList className="px-3">
              {protocol === 'graphql' ? (
                <TabsTrigger value="query">Query</TabsTrigger>
              ) : (
                <TabsTrigger value="params">Params</TabsTrigger>
              )}
              <TabsTrigger value="headers">Headers</TabsTrigger>
              {protocol === 'http' && <TabsTrigger value="body">Body</TabsTrigger>}
              <TabsTrigger value="auth">Auth</TabsTrigger>
              <TabsTrigger value="extract" data-testid="extract-trigger">
                Extract{parseRules(pc[EXTRACT_RULES_KEY]).length > 0 ? ` (${parseRules(pc[EXTRACT_RULES_KEY]).length})` : ''}
              </TabsTrigger>
              <TabsTrigger value="settings">Settings</TabsTrigger>
            </TabsList>

            {protocol === 'graphql' && (
              <TabsContent value="query" className="flex-1 overflow-hidden">
                <Suspense fallback={null}>
                  <GraphQLTab
                    query={editingRequest.bodyContent}
                    variables={pcGet(pc, 'variables')}
                    operationName={pcGet(pc, 'operationName')}
                    schema={pcGet(pc, 'schema') || undefined}
                    onQueryChange={(v) => updateField('bodyContent', v)}
                    onVariablesChange={(v) => updatePc('variables', v)}
                    onOperationNameChange={(v) => updatePc('operationName', v)}
                  />
                </Suspense>
              </TabsContent>
            )}

            {protocol === 'http' && (
              <>
                <TabsContent value="params" className="min-h-0 flex-1 overflow-auto">
                  <ParamsTab
                    params={shownParams}
                    onChange={onParamsChange}
                    pathNames={pathParamNames(url)}
                    pathValues={parsePathParams(pc[PATH_PARAMS_KEY])}
                    onPathChange={(values) => updatePc(PATH_PARAMS_KEY, JSON.stringify(values))}
                  />
                </TabsContent>
                <TabsContent value="body" className="flex-1 overflow-hidden">
                  <Suspense fallback={null}>
                    <BodyTab
                      bodyType={editingRequest.bodyType as BodyType}
                      bodyContent={editingRequest.bodyContent}
                      onTypeChange={onBodyTypeChange}
                      onContentChange={onBodyContentChange}
                    />
                  </Suspense>
                </TabsContent>
              </>
            )}

            <TabsContent value="headers" className="min-h-0 flex-1 overflow-auto">
              <HeadersTab params={editingRequest.headers} onChange={onHeadersChange} />
            </TabsContent>
            <TabsContent value="auth" className="min-h-0 flex-1 overflow-auto">
              <AuthTab
                authType={editingRequest.authType as AuthType}
                authConfig={editingRequest.authConfig}
                onTypeChange={onAuthTypeChange}
                onConfigChange={onAuthConfigChange}
                inheritedFrom={inheritedAuth}
              />
            </TabsContent>
            <TabsContent value="extract" className="min-h-0 flex-1 overflow-auto">
              <ExtractTab value={pc[EXTRACT_RULES_KEY]} onChange={(v) => updatePc(EXTRACT_RULES_KEY, v)} />
            </TabsContent>
            <TabsContent value="settings" className="min-h-0 flex-1 overflow-auto">
              <div className={`${GRID} p-3`}>
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-th-text-secondary">SSL verification</p>
                  <SslEditor
                    value={(editingRequest.sslVerification as SslVerification) ?? 'inherit'}
                    onChange={onSslChange}
                  />
                </div>
                <NetworkEditor
                  layout="inline"
                  value={editingRequest.networkSettings}
                  onChange={onNetworkChange}
                  inherited={inheritedNetwork}
                />
              </div>
            </TabsContent>
          </Tabs>
        )}
      </div>} />
    </div>
  )
}
