import { describe, expect, it } from 'vitest'
import { toHeaderValues, toQueryParams } from '../http-fields'

const row = (key: string, value: string, enabled = true) => ({ key, value, enabled })

describe('toQueryParams', () => {
  it('keeps repeated names and their order, without disabled or unnamed rows', () => {
    expect(toQueryParams([row('id', '1'), row('b', ''), row('id', '2'), row('off', 'x', false), row(' ', 'x')]))
      .toEqual([['id', '1'], ['b', ''], ['id', '2']])
  })
})

describe('toHeaderValues', () => {
  it('groups repeated names regardless of case', () => {
    expect(toHeaderValues([row('X-Tag', 'a'), row('Accept', '*/*'), row('x-tag', 'b'), row('X-Tag', 'c', false), row('', 'x')]))
      .toEqual({ 'X-Tag': ['a', 'b'], Accept: '*/*' })
  })

  it('uses the last value of headers that are only valid once', () => {
    expect(toHeaderValues([row('Content-Type', 'text/plain'), row('content-type', 'application/json')]))
      .toEqual({ 'content-type': 'application/json' })
  })
})
