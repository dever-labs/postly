export interface GraphqlRequest {
  query: string
  /** JSON as typed, possibly with {{placeholders}} that are only valid JSON once filled in. */
  variables?: string
  operationName?: string
}

/** The request body. The variables are inserted as written, so their placeholders can still be filled in. */
export function graphqlBody({ query, variables, operationName }: GraphqlRequest): string {
  const fields = [`"query":${JSON.stringify(query)}`]
  if (variables?.trim()) fields.push(`"variables":${variables.trim()}`)
  if (operationName) fields.push(`"operationName":${JSON.stringify(operationName)}`)
  return `{${fields.join(',')}}`
}

/** Explains what is wrong with filled-in variables, or returns null when they can be sent. */
export function graphqlVariablesError(variables: string | undefined): string | null {
  if (!variables?.trim()) return null
  try {
    const value: unknown = JSON.parse(variables)
    return value === null || (typeof value === 'object' && !Array.isArray(value)) ? null : 'GraphQL variables must be a JSON object'
  } catch (err) {
    return `GraphQL variables are not valid JSON: ${err instanceof Error ? err.message : String(err)}`
  }
}

/** The same check while editing, when the values behind {{placeholders}} are not filled in yet. */
export function graphqlVariablesDraftError(variables: string): string | null {
  return graphqlVariablesError(variables.replace(/\{\{[^{}]+\}\}/g, '0'))
}
