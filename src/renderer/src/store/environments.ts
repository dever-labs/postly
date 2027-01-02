import { create } from 'zustand'
import { toEnvironmentColor } from '@/lib/environmentColors'
import type { EnvVar, Environment } from '../types'

interface EnvironmentsState {
  environments: Environment[]
  activeEnv: Environment | null
  vars: EnvVar[]
  load: () => Promise<void>
  createEnvironment: (name: string) => Promise<void>
  deleteEnvironment: (id: string) => Promise<void>
  /** Makes an environment active; null means none. */
  setActive: (id: string | null) => Promise<void>
  updateEnvironment: (id: string, changes: Partial<Pick<Environment, 'color' | 'isProtected'>>) => Promise<void>
  upsertVar: (envId: string, key: string, value: string, isSecret?: boolean, id?: string) => Promise<void>
  deleteVar: (id: string) => Promise<void>
}

function normalizeEnvironment(raw: Record<string, unknown>): Environment {
  return {
    id: raw.id as string,
    name: raw.name as string,
    isActive: Boolean(raw.isActive ?? raw.is_active ?? false),
    color: toEnvironmentColor(raw.color),
    isProtected: Boolean(raw.isProtected ?? raw.is_protected ?? false),
  }
}

function normalizeEnvVar(raw: Record<string, unknown>): EnvVar {
  return {
    id: raw.id as string,
    envId: (raw.envId ?? raw.env_id) as string,
    key: raw.key as string,
    value: raw.value as string,
    isSecret: Boolean(raw.isSecret ?? raw.is_secret ?? false),
  }
}

export const useEnvironmentsStore = create<EnvironmentsState>((set) => ({
  environments: [],
  activeEnv: null,
  vars: [],

  load: async () => {
    const api = window.api
    const { data, error } = await api.environments.list()
    if (error) {
      console.error('Failed to load environments:', error)
      return
    }

    const rawEnvs: Record<string, unknown>[] = data?.environments ?? data ?? []
    const rawVars: Record<string, unknown>[] = data?.vars ?? []

    const environments = rawEnvs.map(normalizeEnvironment)
    const activeEnv = environments.find((e) => e.isActive) ?? null
    const vars = rawVars.map(normalizeEnvVar)

    set({ environments, activeEnv, vars })
  },

  createEnvironment: async (name: string) => {
    const api = window.api
    const { data, error } = await api.environments.create({ name })
    if (error) {
      console.error('Failed to create environment:', error)
      return
    }
    const env = normalizeEnvironment(data as Record<string, unknown>)
    set((state) => ({ environments: [...state.environments, env] }))
  },

  deleteEnvironment: async (id: string) => {
    const api = window.api
    const { error } = await api.environments.delete({ id })
    if (error) {
      console.error('Failed to delete environment:', error)
      return
    }
    set((state) => {
      const environments = state.environments.filter((e) => e.id !== id)
      const activeEnv = state.activeEnv?.id === id ? null : state.activeEnv
      const vars = state.vars.filter((v) => v.envId !== id)
      return { environments, activeEnv, vars }
    })
  },

  updateEnvironment: async (id, changes) => {
    const { error } = await window.api.environments.update({ id, ...changes })
    if (error) {
      console.error('Failed to update environment:', error)
      return
    }
    set((state) => {
      const environments = state.environments.map((e) => (e.id === id ? { ...e, ...changes } : e))
      return { environments, activeEnv: environments.find((e) => e.isActive) ?? null }
    })
  },

  setActive: async (id: string | null) => {
    const api = window.api
    const { error } = await api.environments.setActive({ id })
    if (error) {
      console.error('Failed to set active environment:', error)
      return
    }
    set((state) => {
      const environments = state.environments.map((e) => ({ ...e, isActive: e.id === id }))
      const activeEnv = environments.find((e) => e.isActive) ?? null
      return { environments, activeEnv }
    })
  },

  upsertVar: async (envId: string, key: string, value: string, isSecret = false, id?: string) => {
    const api = window.api
    const { data, error } = await api.environments.vars.upsert({ envId, key, value, isSecret, id })
    if (error) {
      console.error('Failed to upsert env var:', error)
      return
    }
    const upserted = normalizeEnvVar(data as Record<string, unknown>)
    set((state) => {
      const exists = state.vars.some((v) => v.id === upserted.id)
      const vars = exists
        ? state.vars.map((v) => (v.id === upserted.id ? upserted : v))
        : [...state.vars, upserted]
      return { vars }
    })
  },

  deleteVar: async (id: string) => {
    const api = window.api
    const { error } = await api.environments.vars.delete({ id })
    if (error) {
      console.error('Failed to delete env var:', error)
      return
    }
    set((state) => ({ vars: state.vars.filter((v) => v.id !== id) }))
  },
}))
