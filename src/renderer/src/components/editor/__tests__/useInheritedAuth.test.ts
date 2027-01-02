// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { Folder, Integration } from '@/types'
import { describeInheritedAuth } from '../useInheritedAuth'

const folder = (id: string, authType: string, parentId?: string, integrationId?: string) => ({ id, name: id.toUpperCase(), authType, parentId, integrationId }) as Folder
const integrations = [{ id: 'i1', name: 'Hub', hasToken: true }, { id: 'i2', name: 'No token', hasToken: false }] as Integration[]

describe('describeInheritedAuth', () => {
  it('names the nearest parent with auth and its type', () => {
    const folders = [folder('root', 'basic'), folder('mid', 'bearer', 'root'), folder('leaf', 'inherit', 'mid')]
    expect(describeInheritedAuth('leaf', folders, [])).toBe('MID (Bearer Token)')
    expect(describeInheritedAuth('root', folders, [])).toBe('ROOT (Basic Auth)')
  })

  it('stops at a parent set to None', () => {
    expect(describeInheritedAuth('mid', [folder('root', 'basic'), folder('mid', 'none', 'root')], [])).toBeUndefined()
  })

  it('falls back to the token of the integration', () => {
    expect(describeInheritedAuth('root', [folder('root', 'inherit', undefined, 'i1')], integrations)).toBe('Hub')
    expect(describeInheritedAuth('root', [folder('root', 'inherit', undefined, 'i2')], integrations)).toBeUndefined()
    expect(describeInheritedAuth(undefined, [], integrations)).toBeUndefined()
  })
})
