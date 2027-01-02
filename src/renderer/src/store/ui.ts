import { create } from 'zustand'
import { applyTheme, onOsThemeChange, resolveTheme, saveThemePreference, storedThemePreference, type Theme, type ThemePreference } from '../lib/theme'
import { applyZoom, saveEditorFontSize, storedEditorFontSize, storedZoom, zoomStep } from '../lib/textSize'
import type { CollectionSource } from '../types'

function loadCollapsedSources(): Set<CollectionSource> {
  try {
    const raw = localStorage.getItem('postly-collapsed-sources')
    if (!raw) return new Set()
    return new Set(JSON.parse(raw) as CollectionSource[])
  } catch {
    return new Set()
  }
}

function saveCollapsedSources(sources: Set<CollectionSource>): void {
  localStorage.setItem('postly-collapsed-sources', JSON.stringify([...sources]))
}

export type EditorLayout = 'stacked' | 'side'
/** Share of the space for the request, in percent. */
export const DEFAULT_SPLIT = 50
type EditorSplit = Record<EditorLayout, number>

function loadEditorPrefs(): { editorLayout: EditorLayout; editorSplit: EditorSplit } {
  const split = (value: unknown): number => (typeof value === 'number' && value > 0 && value < 100 ? value : DEFAULT_SPLIT)
  let raw: { layout?: unknown; stacked?: unknown; side?: unknown } = {}
  try { raw = (JSON.parse(localStorage.getItem('postly-editor-layout') ?? '{}') ?? {}) as typeof raw } catch { /* start with the defaults */ }
  return { editorLayout: raw.layout === 'side' ? 'side' : 'stacked', editorSplit: { stacked: split(raw.stacked), side: split(raw.side) } }
}

function saveEditorPrefs(editorLayout: EditorLayout, editorSplit: EditorSplit): void {
  localStorage.setItem('postly-editor-layout', JSON.stringify({ layout: editorLayout, ...editorSplit }))
}

interface ToastItem {
  id: string
  message: string
  type: 'success' | 'error' | 'info'
  action?: ToastAction
}

export interface ToastAction { label: string; onClick: () => void }

export interface Confirmation {
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void | Promise<void>
}

export type GitPendingAction =
  | { type: 'push'; collectionId: string; title: string; subtitle?: string; onCancel?: () => void | Promise<void> }
  | { type: 'delete-collection'; collectionId: string; title: string; subtitle?: string; onCancel?: () => void | Promise<void> }

interface UIState {
  /** The theme on screen. */
  theme: Theme
  themePreference: ThemePreference
  /** Selected tab in the request editor. */
  editorTab: string
  setEditorTab: (tab: string) => void
  /** Size of the whole window in percent. */
  zoom: number
  editorFontSize: number
  settingsOpen: boolean
  settingsTab: string
  sidebarTab: 'apis' | 'environments' | 'history'
  selectedEnvId: string | null
  sidebarWidth: number
  sidebarHidden: boolean
  editorLayout: EditorLayout
  editorSplit: EditorSplit
  pendingGitAction: GitPendingAction | null
  deletingCollectionId: string | null
  confirmation: Confirmation | null
  toasts: ToastItem[]
  collapsedSources: Set<CollectionSource>
  dirtyEditors: Set<string>
  selectedItem: { type: 'collection' | 'group' | 'ai-collection' | 'ai-group' | 'ai-request' | 'add-integration' | 'edit-integration' | 'export-page' | 'import-page' | 'git-source'; id: string } | null
  toggleTheme: () => void
  setTheme: (preference: ThemePreference) => void
  setZoom: (percent: number) => void
  /** One level up or down, or back to normal for 0. */
  stepZoom: (direction: 1 | -1 | 0) => void
  setEditorFontSize: (size: number) => void
  openSettings: (tab?: string) => void
  closeSettings: () => void
  setSidebarTab: (tab: 'apis' | 'environments' | 'history') => void
  setSelectedEnvId: (id: string | null) => void
  setSidebarWidth: (w: number) => void
  toggleSidebar: () => void
  toggleEditorLayout: () => void
  /** Sets the split of the current layout. */
  setEditorSplit: (percent: number) => void
  openGitAction: (action: GitPendingAction) => void
  closeGitAction: () => void
  openDeleteCollection: (collectionId: string) => void
  closeDeleteCollection: () => void
  askToConfirm: (confirmation: Confirmation) => void
  closeConfirmation: () => void
  addToast: (message: string, type: 'success' | 'error' | 'info', action?: ToastAction) => void
  removeToast: (id: string) => void
  toggleSourceCollapsed: (source: CollectionSource) => void
  setEditorDirty: (id: string, dirty: boolean) => void
  selectItem: (type: 'collection' | 'group' | 'ai-collection' | 'ai-group' | 'ai-request' | 'add-integration' | 'edit-integration' | 'export-page' | 'import-page' | 'git-source', id: string) => void
  clearSelectedItem: () => void
}

export const useUIStore = create<UIState>((set, get) => ({
  theme: resolveTheme(storedThemePreference()),
  themePreference: storedThemePreference(),
  editorTab: 'params',
  setEditorTab: (editorTab) => set({ editorTab }),
  zoom: storedZoom(),
  editorFontSize: storedEditorFontSize(),
  settingsOpen: false,
  settingsTab: 'general',
  sidebarTab: 'apis',
  selectedEnvId: null,
  sidebarWidth: 280,
  sidebarHidden: false,
  ...loadEditorPrefs(),
  pendingGitAction: null,
  deletingCollectionId: null,
  confirmation: null,
  toasts: [],
  collapsedSources: loadCollapsedSources(),
  dirtyEditors: new Set<string>(),
  selectedItem: null,

  toggleTheme: () => {
    get().setTheme(get().theme === 'dark' ? 'light' : 'dark')
  },

  setTheme: (preference: ThemePreference) => {
    saveThemePreference(preference)
    set({ theme: applyTheme(preference), themePreference: preference })
  },

  setZoom: (percent) => { applyZoom(percent); set({ zoom: percent }) },
  stepZoom: (direction) => get().setZoom(zoomStep(get().zoom, direction)),
  setEditorFontSize: (size) => { saveEditorFontSize(size); set({ editorFontSize: size }) },

  openSettings: (tab = 'general') => set({ settingsOpen: true, settingsTab: tab }),
  closeSettings: () => set({ settingsOpen: false }),

  setSidebarTab: (tab) => set({ sidebarTab: tab }),
  setSelectedEnvId: (id) => set({ selectedEnvId: id }),

  toggleSidebar: () => set((s) => ({ sidebarHidden: !s.sidebarHidden })),
  setSidebarWidth: (w: number) => set({ sidebarWidth: isNaN(w) ? 280 : w }),
  toggleEditorLayout: () => {
    const editorLayout = get().editorLayout === 'side' ? 'stacked' : 'side'
    saveEditorPrefs(editorLayout, get().editorSplit)
    set({ editorLayout })
  },
  setEditorSplit: (percent: number) => {
    const editorSplit = { ...get().editorSplit, [get().editorLayout]: percent }
    saveEditorPrefs(get().editorLayout, editorSplit)
    set({ editorSplit })
  },

  openGitAction: (action: GitPendingAction) => set((state) => {
    const current = state.pendingGitAction
    if (
      current?.type === 'push' &&
      action.type === 'push' &&
      current.collectionId === action.collectionId &&
      (current.onCancel || action.onCancel)
    ) {
      const currentCancel = current.onCancel
      const nextCancel = action.onCancel
      return {
        pendingGitAction: {
          ...current,
          onCancel: async () => {
            await currentCancel?.()
            await nextCancel?.()
          },
        },
      }
    }
    return { pendingGitAction: action }
  }),
  closeGitAction: () => set({ pendingGitAction: null }),

  openDeleteCollection: (collectionId: string) => set({ deletingCollectionId: collectionId }),
  closeDeleteCollection: () => set({ deletingCollectionId: null }),

  askToConfirm: (confirmation: Confirmation) => set({ confirmation }),
  closeConfirmation: () => set({ confirmation: null }),

  addToast: (message, type, action) => {
    const id = Math.random().toString(36).slice(2)
    set((state) => ({ toasts: [...state.toasts, { id, message, type, action }] }))
  },

  removeToast: (id: string) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }))
  },

  toggleSourceCollapsed: (source: CollectionSource) => {
    const next = new Set(get().collapsedSources)
    if (next.has(source)) {
      next.delete(source)
    } else {
      next.add(source)
    }
    saveCollapsedSources(next)
    set({ collapsedSources: next })
  },

  setEditorDirty: (id: string, dirty: boolean) => {
    const next = new Set(get().dirtyEditors)
    if (dirty) next.add(id); else next.delete(id)
    set({ dirtyEditors: next })
  },

  selectItem:(type: 'collection' | 'group' | 'ai-collection' | 'ai-group' | 'ai-request' | 'add-integration' | 'edit-integration' | 'export-page' | 'import-page' | 'git-source', id: string) => set({ selectedItem: { type, id } }),
  clearSelectedItem: () => set({ selectedItem: null }),
}))

onOsThemeChange(() => {
  const { themePreference } = useUIStore.getState()
  if (themePreference === 'system') useUIStore.setState({ theme: applyTheme(themePreference) })
})
