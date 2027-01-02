import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, Lock, Pencil } from 'lucide-react'
import React, { useState } from 'react'
import { useShortcut } from '@/hooks/useShortcuts'
import { DOT_CLASSES, TINT_CLASSES } from '@/lib/environmentColors'
import { withShortcut } from '@/lib/shortcutHint'
import { cn } from '@/lib/utils'
import { useEnvironmentsStore } from '@/store/environments'
import { useUIStore } from '@/store/ui'
import type { Environment } from '@/types'

const NONE = 'none'
const ITEM = 'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-th-text-secondary outline-hidden data-highlighted:bg-th-surface-hover data-highlighted:text-th-text-primary'

function EnvironmentDot({ environment }: { environment: Environment | null }) {
  return <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', environment?.color ? DOT_CLASSES[environment.color] : 'border border-th-text-subtle')} />
}

/** Shows the environment requests are sent with, and switches it. */
export function EnvironmentSelector() {
  const { environments, activeEnv, setActive } = useEnvironmentsStore()
  const [open, setOpen] = useState(false)
  useShortcut('environment', () => { setOpen((o) => !o); return true })

  const edit = () => {
    const ui = useUIStore.getState()
    ui.setSelectedEnvId(activeEnv?.id ?? environments[0]?.id ?? null)
    ui.setSidebarTab('environments')
  }

  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger
        data-testid="environment-selector"
        aria-label={`Environment: ${activeEnv?.name ?? 'No environment'}${activeEnv?.isProtected ? ', protected' : ''}`}
        title={withShortcut('Switch environment', 'environment')}
        className={cn(
          'flex max-w-56 items-center gap-1.5 rounded-sm border px-2 py-1 text-xs focus:outline-hidden focus-visible:ring-1 focus-visible:ring-blue-500',
          activeEnv?.color ? TINT_CLASSES[activeEnv.color] : 'border-th-border-strong text-th-text-secondary hover:bg-th-surface-raised'
        )}
      >
        <EnvironmentDot environment={activeEnv} />
        <span className="truncate">{activeEnv?.name ?? 'No environment'}</span>
        {activeEnv?.isProtected && <Lock aria-hidden="true" className="h-3 w-3 shrink-0" />}
        <ChevronDown aria-hidden="true" className="h-3 w-3 shrink-0" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className="z-50 max-h-80 min-w-48 max-w-72 overflow-y-auto rounded-md border border-th-border-strong bg-th-surface-raised p-1 shadow-xl">
          <DropdownMenu.RadioGroup value={activeEnv?.id ?? NONE} onValueChange={(id) => void setActive(id === NONE ? null : id)}>
            {[null, ...environments].map((environment) => (
              <DropdownMenu.RadioItem key={environment?.id ?? NONE} value={environment?.id ?? NONE} className={ITEM}>
                <EnvironmentDot environment={environment} />
                <span className="min-w-0 flex-1 truncate">{environment?.name ?? 'No environment'}</span>
                {environment?.isProtected && <Lock aria-label="Protected" className="h-3 w-3 shrink-0 text-th-text-subtle" />}
                <DropdownMenu.ItemIndicator><Check className="h-3 w-3" /></DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-th-border" />
          <DropdownMenu.Item className={ITEM} onSelect={edit}>
            <Pencil aria-hidden="true" className="h-3 w-3" />
            {environments.length > 0 ? 'Edit environments' : 'Create an environment'}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
