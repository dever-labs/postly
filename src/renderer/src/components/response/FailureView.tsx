import { CircleAlert } from 'lucide-react'
import React from 'react'
import { ConsoleTab } from '@/components/response/tabs/ConsoleTab'
import { explainFailure, type FailureLink } from '@/lib/explainFailure'
import { useEnvironmentsStore } from '@/store/environments'
import { useUIStore } from '@/store/ui'
import type { HttpResponse } from '@/types'

function follow({ to }: FailureLink): void {
  const ui = useUIStore.getState()
  if (to !== 'environment') { ui.openSettings(to); return }
  const { activeEnv, environments } = useEnvironmentsStore.getState()
  ui.setSelectedEnvId(activeEnv?.id ?? environments[0]?.id ?? null)
  ui.setSidebarTab('environments')
}

/** Shown instead of a response when there is none: what went wrong and what to do about it. */
export function FailureView({ response }: { response: HttpResponse }) {
  const { title, hint, links } = explainFailure(response.statusText, response.unresolved)
  const logs = response.logs ?? []
  return (
    <div data-testid="response-failure" className="flex h-full flex-col bg-th-bg">
      <div role="alert" className="flex max-h-[70%] shrink-0 gap-3 overflow-y-auto border-b border-th-border px-4 py-4">
        <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-rose-400 light:text-rose-800" />
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-th-text-primary">{title}</p>
          {hint && <p className="mt-1 max-w-2xl break-words text-sm text-th-text-secondary">{hint}</p>}
          {links.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {links.map((link) => (
                <button key={link.label} onClick={() => follow(link)} className="rounded-sm border border-th-border-strong px-2.5 py-1 text-xs text-th-text-secondary hover:bg-th-surface-raised hover:text-th-text-primary">
                  {link.label}
                </button>
              ))}
            </div>
          )}
          {response.statusText !== hint && <p className="mt-3 break-words font-mono text-xs text-th-text-subtle">{response.statusText}</p>}
        </div>
      </div>
      {logs.length > 0 && <div className="min-h-0 flex-1"><ConsoleTab logs={logs} /></div>}
    </div>
  )
}
