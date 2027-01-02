import { queryAll, queryOne } from '../database'
import { createDynamicVariables, summarizeResolutions } from '../../shared/variables'
import { createSubstitution } from './request-variables'
import { variableValues } from './variable-store'

export function activeEnvironment(): { id: string; name: string; values: Record<string, string> } | null {
  const env = queryOne<{ id: string; name: string }>('SELECT id, name FROM environments WHERE is_active = 1 LIMIT 1')
  if (!env) return null
  const vars = queryAll<{ key: string; value: string }>('SELECT key, value FROM env_vars WHERE env_id = ?', [env.id])
  return { ...env, values: Object.fromEntries(vars.map((v) => [v.key, v.value])) }
}

function rootFolderId(folderId: string | undefined): string | null {
  if (!folderId) return null
  return queryOne<{ id: string }>(
    `WITH RECURSIVE lineage AS (
       SELECT id, parent_id FROM folders WHERE id = ?
       UNION ALL
       SELECT f.id, f.parent_id FROM folders f JOIN lineage ON lineage.parent_id = f.id
     )
     SELECT id FROM lineage WHERE parent_id IS NULL`,
    [folderId]
  )?.id ?? null
}

/** Fills in {{variables}} for a request in the given folder, with the same scopes as HTTP requests. */
export function substitutionFor(folderId: string | undefined): {
  sub: (text: string) => string
  /** Throws when a name used so far has no value, for fields where a placeholder can never work. */
  requireResolved: () => void
} {
  const rootId = rootFolderId(folderId)
  const { sub, resolutions } = createSubstitution(
    {
      global: variableValues('global'),
      collection: rootId ? variableValues('collection', rootId) : {},
      environment: activeEnvironment()?.values ?? {},
    },
    createDynamicVariables()
  )
  return {
    sub,
    requireResolved: () => {
      const { unresolved } = summarizeResolutions(resolutions())
      if (unresolved.length > 0) throw new Error(`No value for ${unresolved.join(', ')}. Define it in the active environment, the collection or the global variables.`)
    },
  }
}
