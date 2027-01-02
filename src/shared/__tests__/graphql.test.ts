import { describe, expect, it } from 'vitest'
import { graphqlBody, graphqlVariablesDraftError, graphqlVariablesError } from '../graphql'

describe('graphqlBody', () => {
  it('builds the standard body and leaves out empty parts', () => {
    expect(JSON.parse(graphqlBody({ query: '{ me(name: "x") }', variables: '{"id": 1}', operationName: 'Q' })))
      .toEqual({ query: '{ me(name: "x") }', variables: { id: 1 }, operationName: 'Q' })
    expect(graphqlBody({ query: '{ me }', variables: ' ', operationName: '' })).toBe('{"query":"{ me }"}')
  })
})

describe('GraphQL variable checks', () => {
  it('accepts objects, null and nothing', () => {
    for (const ok of [undefined, '', '  ', '{}', '{"a":[1]}', 'null']) expect(graphqlVariablesError(ok)).toBeNull()
  })

  it('explains invalid JSON and other types', () => {
    expect(graphqlVariablesError('{"a": 1,}')).toMatch(/not valid JSON: /)
    expect(graphqlVariablesError('[1]')).toMatch(/must be a JSON object/)
  })

  it('treats placeholders as values while editing', () => {
    expect(graphqlVariablesDraftError('{"id": {{ID}}, "name": "{{NAME}}"}')).toBeNull()
    expect(graphqlVariablesDraftError('{"id": {{ID}},}')).toMatch(/not valid JSON/)
  })
})
