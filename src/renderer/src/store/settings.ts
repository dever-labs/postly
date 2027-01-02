import { create } from 'zustand'
import type {
  AiSettings,
  GeneralSettings,
} from '../types'

interface SettingsState {
  general: GeneralSettings
  ai: AiSettings
  loaded: boolean
  load: () => Promise<void>
  save: (key: string, value: unknown) => Promise<void>
}

const DEFAULT_GENERAL: GeneralSettings = {
  theme: 'dark',
  defaultTimeout: 30000,
  followRedirects: true,
  sslVerification: true,
  autoUpdate: true,
}
const DEFAULT_AI: AiSettings = { provider: 'openai', apiKey: '', model: '' }

export const useSettingsStore = create<SettingsState>((set) => ({
  general: DEFAULT_GENERAL,
  ai: DEFAULT_AI,
  loaded: false,

  load: async () => {
    const { data, error } = await window.api.settings.getAll()
    if (error) {
      console.error('Failed to load settings:', error)
      return
    }

    const general: GeneralSettings = { ...DEFAULT_GENERAL, ...(data?.general ?? {}) }
    const ai: AiSettings = { ...DEFAULT_AI, ...(data?.ai ?? {}) }

    set({
      general,
      ai,
      loaded: true,
    })
  },

  save: async (key: string, value: unknown) => {
    await window.api.settings.set({ key, value })
    set((state) => ({ ...state, [key]: value }))
  },
}))
