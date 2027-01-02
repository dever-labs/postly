import { Check, Eye, EyeOff, Plus, RotateCcw, Save, Search, Trash2 } from 'lucide-react'
import React, { useEffect, useRef, useState } from 'react'
import { useEnvironmentsStore } from '@/store/environments'
import { useUIStore } from '@/store/ui'
import { EnvironmentOptions } from '@/components/environments/EnvironmentOptions'
import { deleteEnvironmentWithConfirm } from '@/lib/deleteActions'
import { cn } from '@/lib/utils'
import type { EnvVar } from '@/types'

// ─── Variable row ─────────────────────────────────────────────────────────────

function VarRow({
  varItem,
  onChange,
  onDelete,
}: {
  varItem: EnvVar
  onChange: (updated: EnvVar) => void
  onDelete: () => void
}) {
  const [reveal, setReveal] = useState(false)

  return (
    <div className="group/row grid grid-cols-[1fr_1fr_36px_36px] items-center gap-2">
      <input
        value={varItem.key}
        onChange={(e) => onChange({ ...varItem, key: e.target.value })}
        placeholder="VARIABLE_NAME"
        className="rounded-md border border-th-border bg-th-surface px-3 py-2 font-mono text-sm text-th-text-primary placeholder-th-text-faint outline-hidden focus:border-th-border-strong focus:outline-hidden"
      />
      <input
        type={varItem.isSecret && !reveal ? 'password' : 'text'}
        value={varItem.value}
        onChange={(e) => onChange({ ...varItem, value: e.target.value })}
        placeholder="value"
        className="rounded-md border border-th-border bg-th-surface px-3 py-2 font-mono text-sm text-th-text-primary placeholder-th-text-faint outline-hidden focus:border-th-border-strong focus:outline-hidden"
      />
      <button
        onClick={() => varItem.isSecret ? setReveal((r) => !r) : onChange({ ...varItem, isSecret: true })}
        title={varItem.isSecret ? (reveal ? 'Hide value' : 'Reveal value') : 'Mark as secret'}
        className={cn(
          'flex h-9 w-9 items-center justify-center rounded-md border transition-colors focus:outline-hidden',
          varItem.isSecret
            ? 'border-amber-700/50 bg-amber-900/20 text-amber-400 light:text-amber-800 hover:bg-amber-900/40'
            : 'border-th-border bg-th-surface text-th-text-faint hover:text-th-text-muted'
        )}
      >
        {varItem.isSecret && !reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
      <button
        onClick={onDelete}
        className="flex h-9 w-9 items-center justify-center rounded-md border border-th-border bg-th-surface text-th-text-faint transition-colors hover:border-rose-700/50 hover:bg-rose-900/20 hover:text-rose-400 focus:outline-hidden"
        title="Delete variable"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  )
}

// ─── Main editor ──────────────────────────────────────────────────────────────

export function EnvironmentEditor() {
  const { environments, vars, setActive, upsertVar, deleteVar, load } = useEnvironmentsStore()
  const { selectedEnvId } = useUIStore()

  const env = environments.find((e) => e.id === selectedEnvId) ?? null
  const envVars = vars.filter((v) => v.envId === selectedEnvId)

  const [name, setName] = useState(env?.name ?? '')
  const [localVars, setLocalVarsState] = useState<EnvVar[]>([])
  const [saved, setSaved] = useState(false)
  const [isDirty, setIsDirty] = useState(false)
  const [varSearch, setVarSearch] = useState('')
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingDraftVars = useRef<EnvVar[] | null>(null)
  const undoStack = useRef<EnvVar[][]>([])
  const undoPushTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedVars = useRef<EnvVar[]>([])

  const clearUndo = () => {
    undoStack.current = []
    if (undoPushTimer.current) { clearTimeout(undoPushTimer.current); undoPushTimer.current = null }
  }

  const pushUndo = (snapshot: EnvVar[]) => {
    if (undoStack.current.length >= 50) undoStack.current.shift()
    undoStack.current.push(snapshot.map((v) => ({ ...v })))
  }

  const scheduleDraft = (vars: EnvVar[]) => {
    if (!env) return
    pendingDraftVars.current = vars
    if (draftTimer.current) clearTimeout(draftTimer.current)
    draftTimer.current = setTimeout(() => {
      draftTimer.current = null
      pendingDraftVars.current = null
      window.api.drafts.env.upsert({ envId: env.id, varsJson: JSON.stringify(vars) })
    }, 500)
  }

  const setLocalVars = (updater: EnvVar[] | ((prev: EnvVar[]) => EnvVar[])) => {
    setLocalVarsState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      // Push undo snapshot with 50ms debounce to batch rapid changes
      if (!undoPushTimer.current) {
        const snap = prev.map((v) => ({ ...v }))
        undoPushTimer.current = setTimeout(() => {
          undoPushTimer.current = null
          pushUndo(snap)
        }, 50) // short delay so sync changes are batched
      }
      setIsDirty(true)
      scheduleDraft(next)
      return next
    })
  }

  // Load from draft or store when selected env changes
  useEffect(() => {
    let aborted = false
    setName(env?.name ?? '')
    if (!env) { setLocalVarsState([]); setIsDirty(false); return }
    const load = async () => {
      // Capture saved state before any draft overlay
      savedVars.current = envVars.map((v) => ({ ...v }))
      try {
        const { data } = await window.api.drafts.env.get({ envId: env.id }) as { data: Record<string, unknown> | null }
        if (aborted) return
        if (data?.vars_json) {
          try {
            setLocalVarsState(JSON.parse(data.vars_json as string) as EnvVar[])
            setIsDirty(true)
            return
          } catch { /* fall through */ }
        }
      } catch { /* fall through to saved state */ }
      if (aborted) return
      setLocalVarsState(envVars)
      setIsDirty(false)
    }
    load()
    return () => {
      aborted = true
      if (draftTimer.current) {
        clearTimeout(draftTimer.current)
        draftTimer.current = null
        const pending = pendingDraftVars.current
        if (env && pending) {
          pendingDraftVars.current = null
          window.api.drafts.env.upsert({ envId: env.id, varsJson: JSON.stringify(pending) })
        }
      }
      clearUndo()
    }
  }, [env?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Reflect external store changes (e.g., after full load) when not dirty
  useEffect(() => {
    if (!isDirty) setLocalVarsState(envVars)
  }, [vars.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleNameBlur = async () => {
    if (!env || !name.trim() || name.trim() === env.name) return
    await window.api.environments.rename({ id: env.id, name: name.trim() })
    load()
  }

  const handleSave = async () => {
    if (!env) return
    if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null }
    clearUndo()
    for (const v of localVars) {
      await upsertVar(env.id, v.key, v.value, v.isSecret, v.id)
    }
    // Remove vars from the store that were deleted in the draft
    const savedIds = new Set(localVars.map((v) => v.id))
    for (const v of envVars) {
      if (!savedIds.has(v.id)) await deleteVar(v.id)
    }
    await window.api.drafts.env.delete({ envId: env.id })
    savedVars.current = localVars.map((v) => ({ ...v }))
    setIsDirty(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const handleDiscard = async () => {
    if (!env) return
    if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null }
    clearUndo()
    await window.api.drafts.env.delete({ envId: env.id })
    setLocalVarsState(envVars)
    setIsDirty(false)
  }

  const handleAddVar = () => {
    if (!env) return
    const newVar: EnvVar = { id: crypto.randomUUID(), envId: env.id, key: '', value: '', isSecret: false }
    setLocalVars((prev) => [...prev, newVar])
  }

  const handleDeleteVar = (id: string) => {
    setLocalVars((prev) => prev.filter((v) => v.id !== id))
  }

  const handleDelete = () => {
    if (env) deleteEnvironmentWithConfirm(env, localVars.length)
  }

  const handleUndo = () => {
    const previous = undoStack.current.pop()
    if (!previous) return
    if (undoPushTimer.current) { clearTimeout(undoPushTimer.current); undoPushTimer.current = null }
    setLocalVarsState(previous)
    // Dirty only if the restored state differs from the originally saved vars
    const atSaved = JSON.stringify(previous) === JSON.stringify(savedVars.current)
    if (atSaved) {
      setIsDirty(false)
      if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null }
      if (env) window.api.drafts.env.delete({ envId: env.id })
    } else {
      setIsDirty(true)
      scheduleDraft(previous)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
      const el = e.target
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)) return
      e.preventDefault()
      handleUndo()
    }
  }

  // ── Empty state ────────────────────────────────────────────────────────────
  if (!env) {
    return (
      <div className="flex h-full flex-1 flex-col bg-th-bg">
        <div className="drag-region shrink-0 px-6 pt-8 pb-4" />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-th-text-faint">
          <div className="rounded-full border border-th-border p-6">
            <svg className="h-10 w-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.2}
                d="M3.75 9h16.5m-16.5 6.75h16.5M3 4.5h18M3 19.5h18" />
            </svg>
          </div>
          <p className="text-sm">Select an environment to edit</p>
          <p className="text-xs text-th-text-faint">or create one from the sidebar</p>
        </div>
      </div>
    )
  }

  // ── Editor ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden bg-th-bg" onKeyDown={onKeyDown}>
      {/* Header — drag-region; pt-8 clears title bar height, pr-40 clears window controls (min/max/close ~138px) */}
      <div className="drag-region flex shrink-0 items-center justify-between border-b border-th-border pl-6 pr-48 pt-8 pb-4">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={handleNameBlur}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          className="no-drag min-w-0 flex-1 bg-transparent text-lg font-semibold text-th-text-primary outline-hidden placeholder-th-text-faint focus:border-b focus:border-blue-500"
        />
        <div className="no-drag flex shrink-0 items-center gap-2">
          {!env.isActive && (
            <button
              onClick={() => setActive(env.id)}
              className="rounded-md border border-th-border-strong px-3 py-1.5 text-sm text-th-text-muted transition-colors hover:border-emerald-700/60 hover:bg-emerald-900/20 hover:text-emerald-400 focus:outline-hidden"
            >
              Set as active
            </button>
          )}
          <button
            onClick={handleDelete}
            className="rounded-md border border-th-border-strong px-3 py-1.5 text-sm text-th-text-subtle transition-colors hover:border-rose-700/50 hover:bg-rose-900/20 hover:text-rose-400 focus:outline-hidden"
          >
            Delete
          </button>
        </div>
      </div>

      {/* Variables */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <EnvironmentOptions environment={env} />
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-th-text-faint" />
            <input
              value={varSearch}
              onChange={(e) => setVarSearch(e.target.value)}
              placeholder="Search variables…"
              className="w-full rounded-sm border border-th-border-strong bg-th-surface py-1.5 pl-8 pr-3 text-sm text-th-text-primary placeholder:text-th-text-faint focus:border-th-border-strong focus:outline-hidden focus:ring-1 focus:ring-th-border-strong"
            />
          </div>
          <span className="shrink-0 text-xs text-th-text-faint">{localVars.length} variable{localVars.length !== 1 ? 's' : ''}</span>
        </div>

        {localVars.length > 0 && (
          <div className="mb-2 grid grid-cols-[1fr_1fr_36px_36px] gap-2 px-0.5">
            <span className="text-xs font-medium uppercase tracking-wide text-th-text-faint">Key</span>
            <span className="text-xs font-medium uppercase tracking-wide text-th-text-faint">Value</span>
            <span />
            <span />
          </div>
        )}

        <div className="flex flex-col gap-2">
          {localVars
            .filter((v) => !varSearch || v.key.toLowerCase().includes(varSearch.toLowerCase()) || v.value.toLowerCase().includes(varSearch.toLowerCase()))
            .map((v) => (
              <VarRow
                key={v.id}
                varItem={v}
                onChange={(updated) => setLocalVars((prev) => prev.map((x) => x.id === updated.id ? updated : x))}
                onDelete={() => handleDeleteVar(v.id)}
              />
            ))}
          {localVars.length === 0 && (
            <p className="py-4 text-sm italic text-th-text-faint">No variables yet — add one below</p>
          )}
          {localVars.length > 0 && varSearch && localVars.filter((v) => v.key.toLowerCase().includes(varSearch.toLowerCase()) || v.value.toLowerCase().includes(varSearch.toLowerCase())).length === 0 && (
            <p className="py-4 text-sm italic text-th-text-faint">No variables match "{varSearch}"</p>
          )}
        </div>

        <button
          onClick={handleAddVar}
          className="mt-4 flex items-center gap-2 rounded-md border border-dashed border-th-border-strong px-4 py-2.5 text-sm text-th-text-subtle transition-colors hover:border-th-text-muted hover:text-th-text-secondary focus:outline-hidden"
        >
          <Plus className="h-4 w-4" /> Add variable
        </button>

        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={handleSave}
            className={cn(
              'flex items-center gap-1.5 rounded-md border px-4 py-2.5 text-sm transition-colors focus:outline-hidden',
              saved
                ? 'border-emerald-700/50 bg-emerald-900/20 text-emerald-400 light:text-emerald-800'
                : 'border-th-border-strong text-th-text-muted hover:border-blue-500/50 hover:bg-blue-500/10 hover:text-blue-400'
            )}
          >
            {saved ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {saved ? 'Saved' : 'Save'}
          </button>
          {isDirty && (
            <button
              onClick={handleDiscard}
              className="flex items-center gap-1.5 rounded-md border border-th-border px-4 py-2.5 text-sm text-th-text-subtle transition-colors hover:border-th-border-strong hover:text-th-text-primary focus:outline-hidden"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Discard changes
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
