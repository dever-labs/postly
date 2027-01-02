import { FilePlus2, FolderInput, Link2, Terminal } from 'lucide-react'
import React from 'react'
import { createRequestInContext } from '@/lib/requestActions'
import { shortcutLabels } from '@/lib/shortcuts'
import { useCollectionsStore } from '@/store/collections'
import { useCurlImportStore } from '@/store/curlImport'
import { useUIStore } from '@/store/ui'

/** Shown when no request is open: what to start with in a new app, or how to open one. */
export function NoRequest() {
  const loaded = useCollectionsStore((s) => s.loaded)
  const isFirstRun = useCollectionsStore((s) => s.requests.length === 0)
  const selectItem = useUIStore((s) => s.selectItem)
  const shortcut = shortcutLabels('new-request', window.api.platform === 'darwin')[0]

  const actions = [
    { icon: FilePlus2, label: 'New request', text: 'Enter a URL and send it', keys: shortcut, onClick: () => void createRequestInContext() },
    { icon: FolderInput, label: 'Import', text: 'OpenAPI, Postman, Insomnia or Bruno', onClick: () => selectItem('import-page', '') },
    { icon: Terminal, label: 'Paste cURL', text: 'Turn a command into a request', onClick: () => useCurlImportStore.getState().show() },
    { icon: Link2, label: 'Connect a source', text: 'Git, Backstage, GitHub or GitLab', onClick: () => selectItem('add-integration', '') },
  ]

  return (
    <div data-testid="no-request" className="flex h-full flex-col overflow-auto bg-th-bg">
      <div className="drag-region shrink-0 px-4 pt-8 pb-4" />
      <div className="m-auto flex w-full max-w-xl flex-col items-center gap-5 px-6 pb-16">
        {loaded && (isFirstRun ? (
          <>
            <h1 className="text-lg font-semibold text-th-text-primary">Start with your first request</h1>
            <div className="grid w-full grid-cols-2 gap-3">
              {actions.map(({ icon: Icon, label, text, keys, onClick }) => (
                <button key={label} onClick={onClick} className="flex items-start gap-3 rounded-lg border border-th-border bg-th-surface p-4 text-left hover:border-th-border-strong hover:bg-th-surface-hover">
                  <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-blue-400 light:text-blue-800" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2 text-sm font-medium text-th-text-primary">
                      {label}
                      {keys && <kbd className="font-mono text-xs font-normal text-th-text-subtle">{keys}</kbd>}
                    </span>
                    <span className="mt-0.5 block text-xs text-th-text-subtle">{text}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-th-text-subtle">Select a request in the sidebar, or create one.</p>
            <button onClick={() => void createRequestInContext()} className="rounded-md border border-th-border px-3 py-1.5 text-sm text-th-text-secondary hover:border-th-border-strong hover:text-th-text-primary">
              New request {shortcut && <kbd className="ml-1 font-mono text-xs text-th-text-subtle">{shortcut}</kbd>}
            </button>
          </>
        ))}
      </div>
    </div>
  )
}
