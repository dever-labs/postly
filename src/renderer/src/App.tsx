import { ShortcutCheatSheet } from '@/components/shortcuts/ShortcutCheatSheet'
import { CurlImportDialog } from '@/components/editor/CurlImportDialog'
import { CommandPalette } from '@/components/palette/CommandPalette'
import React, { useEffect } from 'react'
import { AppShell } from './components/layout/AppShell'
import { WindowControls } from './components/layout/WindowControls'
import { SettingsModal } from './components/settings/SettingsModal'
import { GitCommitOverlay } from './components/git/GitCommitOverlay'
import { DeleteCollectionOverlay } from './components/collections/DeleteCollectionOverlay'
import { ConfirmDialog } from './components/ui/ConfirmDialog'
import { Toaster } from './components/ui/Toast'
import { TooltipProvider } from './components/ui/Tooltip'
import { UpdateNotification } from './components/update/UpdateNotification'
import { useCollectionsStore } from './store/collections'
import { useEnvironmentsStore } from './store/environments'
import { useIntegrationsStore } from './store/integrations'
import { useVariablesStore } from './store/variables'
import { useUIStore } from './store/ui'

export default function App(): React.ReactElement {
  const loadCollections = useCollectionsStore((s) => s.load)
  const loadEnvironments = useEnvironmentsStore((s) => s.load)
  const loadIntegrations = useIntegrationsStore((s) => s.load)
  const loadVariables = useVariablesStore((s) => s.load)

  useEffect(() => {
    // postly:// deep links: main does the work (sign-in, sync, lookup) and tells us what to open.
    // Subscribe before signalling readiness so no link is missed.
    const offDeepLink = window.api.deepLink?.onOpen(({ collectionId }) => {
      void Promise.all([loadIntegrations(), loadCollections()]).then(() => {
        if (!collectionId) return
        const ui = useUIStore.getState()
        ui.setSidebarTab('apis')
        ui.selectItem('collection', collectionId)
      })
    })
    window.api.waitForReady().then(() => {
      void Promise.all([
        loadCollections(),
        loadEnvironments(),
        loadIntegrations(),
        loadVariables(),
      ])
      void window.api.deepLink?.ready()
    })
    return () => offDeepLink?.()
  }, [loadCollections, loadEnvironments, loadIntegrations, loadVariables])

  return (
    <TooltipProvider delayDuration={400}>
      <div data-testid="app-root" className="relative h-screen w-screen bg-th-bg text-th-text-primary flex flex-col overflow-hidden">
        <UpdateNotification />
        <AppShell />
        {/* Pinned to the window corner so it stays put when the update banner is shown */}
        {window.api.platform !== 'darwin' && <WindowControls />}
        <SettingsModal />
        <GitCommitOverlay />
        <CommandPalette />
        <CurlImportDialog />
        <ShortcutCheatSheet />
        <DeleteCollectionOverlay />
        <ConfirmDialog />
        <Toaster />
      </div>
    </TooltipProvider>
  )
}
