/**
 * Keeps the URL and the Params tab in step. A request stores its address in `url` and its query
 * parameters as rows, and both are sent. Older requests can also have a query in `url` itself:
 * it is shown in both places, and moves to the rows when either is edited.
 */
export interface ParamRow { id: string; key: string; value: string; enabled: boolean }

/** Request settings key for the path parameter values, as JSON. */
export const PATH_PARAMS_KEY = 'pathParams'

const VARIABLE = /(\{\{[^{}&#%+=]*\}\})/
/** Query text without a name and value, such as `flag` or `{{query}}`. It has no row of its own and stays in the URL. */
const isBare = (segment: string): boolean => segment.indexOf('=') < 1
const URL_ROW = 'url-'

/** Applies a function to the text around variables, which stay as written. */
const aroundVariables = (text: string, fn: (part: string) => string): string =>
  text.split(VARIABLE).map((part, i) => (i % 2 ? part : fn(part))).join('')

const decode = (text: string): string => aroundVariables(text, (part) => {
  const spaced = part.replace(/\+/g, ' ')
  try { return decodeURIComponent(spaced) } catch { return spaced }
})
/** Encodes only what would change the meaning, so the URL stays readable. */
const encode = (text: string, isKey = false): string =>
  aroundVariables(text, (part) => part.replace(isKey ? /[%&#+\s=]/g : /[%&#+\s]/g, encodeURIComponent))

function splitUrl(url: string): { base: string; segments: string[]; hash: string } {
  const hashAt = url.indexOf('#')
  const hash = hashAt < 0 ? '' : url.slice(hashAt)
  const rest = hashAt < 0 ? url : url.slice(0, hashAt)
  const queryAt = rest.indexOf('?')
  return {
    base: queryAt < 0 ? rest : rest.slice(0, queryAt),
    segments: queryAt < 0 ? [] : rest.slice(queryAt + 1).split('&').filter(Boolean),
    hash,
  }
}

const joinUrl = (base: string, segments: string[], hash: string): string => `${base}${segments.length > 0 ? `?${segments.join('&')}` : ''}${hash}`

const toRow = (segment: string, id: string): ParamRow => {
  const eq = segment.indexOf('=')
  return isBare(segment) ? { id, key: segment, value: '', enabled: true } : { id, key: decode(segment.slice(0, eq)), value: decode(segment.slice(eq + 1)), enabled: true }
}

/** Every query parameter of the request: those in the URL first, then the rows. */
export function allParams(url: string, params: ParamRow[]): ParamRow[] {
  const { segments } = splitUrl(url)
  return segments.length === 0 ? params : [...segments.map((s, i) => toRow(s, `${URL_ROW}${i}`)), ...params]
}

const inUrl = (row: ParamRow): boolean => row.enabled && row.key.trim() !== ''

/** The URL with the enabled rows in it, as shown in the URL bar. */
export function displayUrl(url: string, params: ParamRow[]): string {
  const rows = params.filter(inUrl)
  if (rows.length === 0) return url
  const { base, segments, hash } = splitUrl(url)
  return joinUrl(base, [...segments, ...rows.map((r) => `${encode(r.key, true)}=${encode(r.value)}`)], hash)
}

const withOwnId = (row: ParamRow): ParamRow => (row.id.startsWith(URL_ROW) ? { ...row, id: crypto.randomUUID() } : row)

/** The request after its URL was edited. Rows that are not in the URL keep their place. */
export function applyUrlEdit(text: string, url: string, params: ParamRow[]): { url: string; params: ParamRow[] } {
  const { base, segments, hash } = splitUrl(text)
  const bare = segments.filter(isBare)
  const entered = segments.filter((s) => !isBare(s)).map((s) => toRow(s, URL_ROW))
  const old = splitUrl(url).segments
  const rows: ParamRow[] = []
  for (const row of allParams(url, params).filter((_, i) => !old[i] || !isBare(old[i]))) {
    if (!inUrl(row)) { rows.push(row); continue }
    const next = entered.shift()
    if (next) rows.push(next.key === row.key && next.value === row.value ? row : { ...row, key: next.key, value: next.value })
  }
  const merged = [...rows, ...entered].map(withOwnId)
  const unchanged = merged.length === params.length && merged.every((row, i) => row === params[i])
  return { url: joinUrl(base, bare, hash), params: unchanged ? params : merged }
}

/** The request after the rows of `allParams` were edited. */
export function applyParamsEdit(rows: ParamRow[], url: string): { url: string; params: ParamRow[] } {
  const { base, segments, hash } = splitUrl(url)
  const isKept = (row: ParamRow): boolean => {
    const segment = row.id.startsWith(URL_ROW) ? segments[Number(row.id.slice(URL_ROW.length))] : undefined
    return segment !== undefined && isBare(segment) && row.enabled && row.key === segment && row.value === ''
  }
  return { url: joinUrl(base, rows.filter(isKept).map((r) => r.key), hash), params: rows.filter((r) => !isKept(r)).map(withOwnId) }
}

/** The same for every way to write the same URL and query, so nothing counts as changed when only the spelling differs. */
export function canonicalUrl(url: string, params: ParamRow[] = []): string {
  const next = applyUrlEdit(displayUrl(url, params), '', [])
  return JSON.stringify([displayUrl(next.url, next.params), params.filter((r) => !inUrl(r)).map((r) => [r.key, r.value, r.enabled])])
}

// ── Path parameters ──────────────────────────────────────────────────────────

const PATH_PARAM = /\/:([A-Za-z_][\w-]*)(?=\/|$)/g

function replacePathParams(url: string, replace: (name: string) => string | null): string {
  const end = url.search(/[?#]/)
  const base = end < 0 ? url : url.slice(0, end)
  const origin = /^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/]*/i.exec(base)?.[0] ?? ''
  const path = base.slice(origin.length).replace(PATH_PARAM, (whole, name: string) => {
    const value = replace(name)
    return value === null ? whole : `/${value}`
  })
  return `${origin}${path}${end < 0 ? '' : url.slice(end)}`
}

/** Names of the `:name` segments in the path of a URL. */
export function pathParamNames(url: string): string[] {
  const names = new Set<string>()
  replacePathParams(url, (name) => { names.add(name); return null })
  return [...names]
}

/** Fills in the `:name` segments. Those without a value are left as written. */
export const fillPathParams = (url: string, values: Record<string, string>, encodeValue: (value: string) => string): string =>
  replacePathParams(url, (name) => (Object.hasOwn(values, name) && values[name] !== '' ? encodeValue(values[name]) : null))

export function parsePathParams(raw: unknown): Record<string, string> {
  try {
    const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'))
  } catch { return {} }
}
