import { describe, expect, it } from 'vitest'
import { allParams, applyParamsEdit, applyUrlEdit, canonicalUrl, displayUrl, fillPathParams, parsePathParams, pathParamNames, type ParamRow } from '../request-url'

const row = (key: string, value: string, enabled = true, id = `id-${key}`): ParamRow => ({ id, key, value, enabled })
const plain = (rows: ParamRow[]) => rows.map((r) => [r.key, r.value, r.enabled])

describe('query parameters', () => {
  it('move from the URL to rows, decoded, with variables and the fragment as written', () => {
    const edit = applyUrlEdit('{{base}}/a?status=open&q=a%20b+c&t={{token}}&x=1=2&bad=%zz#part', '{{base}}/a', [])
    expect(edit.url).toBe('{{base}}/a#part')
    expect(plain(edit.params)).toEqual([['status', 'open', true], ['q', 'a b c', true], ['t', '{{token}}', true], ['x', '1=2', true], ['bad', '%zz', true]])
    expect(new Set(edit.params.map((p) => p.id)).size).toBe(5)
  })

  it('show enabled rows in the URL, encoding only what is needed', () => {
    const rows = [row('q', 'a b&c'), row('off', '1', false), row('', 'no name'), row('k=', '100%'), row('v', '{{x}}/é,"')]
    expect(displayUrl('http://h/a#f', rows)).toBe('http://h/a?q=a%20b%26c&k%3D=100%25&v={{x}}/é,"#f')
    expect(plain(applyUrlEdit(displayUrl('http://h/a', rows), 'http://h/a', rows).params)).toEqual(plain(rows))
  })

  it('keep disabled rows, their place and all ids when the URL is edited', () => {
    const rows = [row('a', '1'), row('off', 'x', false), row('b', '2')]
    const edited = applyUrlEdit('http://h/p?a=1&b=3&c=4', 'http://h', rows)
    expect(plain(edited.params)).toEqual([['a', '1', true], ['off', 'x', false], ['b', '3', true], ['c', '4', true]])
    expect(edited.params.slice(0, 3).map((p) => p.id)).toEqual(rows.map((p) => p.id))
    expect(plain(applyUrlEdit('http://h', 'http://h', rows).params)).toEqual([['off', 'x', false]])
    expect(applyUrlEdit('http://h/p?a=1&b=2', 'http://h', rows).params).toBe(rows)
  })

  it('list a query stored in the URL once, and move it to the rows on edit', () => {
    const url = 'http://h/p?a=1'
    const params = [row('b', '2')]
    const all = allParams(url, params)
    expect(plain(all)).toEqual([['a', '1', true], ['b', '2', true]])
    expect(displayUrl(url, params)).toBe('http://h/p?a=1&b=2')
    const fromParams = applyParamsEdit(all.map((r) => (r.key === 'a' ? { ...r, enabled: false } : r)), url)
    expect([fromParams.url, plain(fromParams.params)]).toEqual(['http://h/p', [['a', '1', false], ['b', '2', true]]])
    const fromUrl = applyUrlEdit('http://h/p?a=1&b=5', url, params)
    expect([fromUrl.url, plain(fromUrl.params)]).toEqual(['http://h/p', [['a', '1', true], ['b', '5', true]]])
  })

  it('leave text without a name and value in the URL', () => {
    const edit = applyUrlEdit('http://h?{{query}}&a=1&flag', 'http://h', [])
    expect([edit.url, plain(edit.params)]).toEqual(['http://h?{{query}}&flag', [['a', '1', true]]])
    const all = allParams(edit.url, edit.params)
    expect(plain(all)).toEqual([['{{query}}', '', true], ['flag', '', true], ['a', '1', true]])
    expect(applyParamsEdit(all, edit.url)).toEqual(edit)
    expect(applyParamsEdit(all.slice(1), edit.url).url).toBe('http://h?flag')
    const off = applyParamsEdit(all.map((r) => (r.key === 'flag' ? { ...r, enabled: false } : r)), edit.url)
    expect([off.url, plain(off.params)]).toEqual(['http://h?{{query}}', [['flag', '', false], ['a', '1', true]]])
  })

  it('treat different spellings of the same URL as equal', () => {
    expect(canonicalUrl('http://h?')).toBe(canonicalUrl('http://h'))
    expect(canonicalUrl('http://h?a=x%20y')).toBe(canonicalUrl('http://h', [row('a', 'x y')]))
    expect(canonicalUrl('http://h?a=1')).not.toBe(canonicalUrl('http://h?a=2'))
    expect(canonicalUrl('http://h', [row('a', '1', false)])).not.toBe(canonicalUrl('http://h'))
  })
})

describe('path parameters', () => {
  it('are whole segments of the path only', () => {
    expect(pathParamNames('http://localhost:8080/users/:id/posts/:post-id/:id?x=/:no#/:no')).toEqual(['id', 'post-id'])
    expect(pathParamNames('{{base}}/:id')).toEqual(['id'])
    expect(pathParamNames('http://h/v1/items:cancel/a:b')).toEqual([])
  })
  it('are encoded, and left as written without a value', () => {
    expect(fillPathParams('http://h:1/u/:id/:other?q=/:id', { id: 'a/b c' }, encodeURIComponent)).toBe('http://h:1/u/a%2Fb%20c/:other?q=/:id')
    expect(fillPathParams('/:constructor', {}, encodeURIComponent)).toBe('/:constructor')
  })
  it('ignore damaged stored values', () => {
    expect([parsePathParams('{"a":"1","b":2}'), parsePathParams('['), parsePathParams(undefined)]).toEqual([{ a: '1' }, {}, {}])
  })
})
