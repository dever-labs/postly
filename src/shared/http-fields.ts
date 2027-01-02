/** Headers as sent: a name that was entered more than once has a list of values. */
export type HeaderValues = Record<string, string | string[]>
/** Query parameters in the order they were entered; names can repeat. */
export type QueryParams = [name: string, value: string][]

interface FieldRow { key: string; value: string; enabled: boolean }

/** Headers that are only valid once. The last one entered is used. */
const SINGLE_HEADERS = new Set(['authorization', 'content-length', 'content-type', 'host', 'proxy-authorization', 'user-agent'])

const active = (rows: FieldRow[]): FieldRow[] => rows.filter((r) => r.enabled && r.key.trim() !== '')

export const toQueryParams = (rows: FieldRow[]): QueryParams => active(rows).map((r) => [r.key, r.value])

/** Groups rows by header name, ignoring case, because HTTP does too. */
export function toHeaderValues(rows: FieldRow[]): HeaderValues {
  const byName = new Map<string, { key: string; values: string[] }>()
  for (const { key, value } of active(rows)) {
    const name = key.toLowerCase()
    const seen = byName.get(name)
    if (!seen || SINGLE_HEADERS.has(name)) byName.set(name, { key, values: [value] })
    else seen.values.push(value)
  }
  return Object.fromEntries([...byName.values()].map(({ key, values }) => [key, values.length === 1 ? values[0] : values]))
}
