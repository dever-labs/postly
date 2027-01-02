/** Where a button next to the explanation leads. */
export type FailureLink = { label: string; to: 'environment' | 'general' | 'network' | 'certificates' | 'variables' }

export interface Failure {
  title: string
  hint?: string
  links: FailureLink[]
}

const NETWORK: FailureLink = { label: 'Proxy settings', to: 'network' }
const TIMEOUT: FailureLink = { label: 'Default timeout', to: 'general' }
const CERTIFICATES: FailureLink = { label: 'Certificates', to: 'certificates' }
const SSL: FailureLink = { label: 'SSL verification', to: 'general' }

const seconds = (ms: string) => `${Number(ms) / 1000} s`

/** What went wrong and what to do about it, from the technical error of a request that got no response. */
const RULES: [RegExp, (match: RegExpMatchArray) => Failure][] = [
  [/^(Request cancelled|canceled)/i, () => ({ title: 'Request cancelled', links: [] })],
  // These already say what to do
  [/^(Could not reach proxy|Proxy .* requires authentication)/, (m) => ({ title: m[1].startsWith('Could') ? 'Could not reach the proxy' : 'The proxy requires a username and password', hint: m.input, links: [NETWORK] })],
  [/ECONNREFUSED(?: (\S+))?/, (m) => ({ title: `Could not connect to ${m[1] ?? 'the server'}. Is the server running?`, hint: 'The computer answered, but nothing accepts connections on that port. Check the port in the URL.', links: [] })],
  [/ENOTFOUND(?: (\S+))?/, (m) => ({ title: `Could not find the server ${m[1] ?? ''}`.trim(), hint: 'Check the spelling of the host name. Some names only work on a company network or VPN, or through a proxy.', links: [NETWORK] })],
  [/EAI_AGAIN/, () => ({ title: 'Could not look up the host name', hint: 'The name server did not answer. Check the network connection.', links: [NETWORK] })],
  [/EHOSTUNREACH|ENETUNREACH/, () => ({ title: 'The server cannot be reached from this network', hint: 'Check the network connection, and the VPN if the server needs one.', links: [NETWORK] })],
  [/^Connect timeout: no connection after (\d+)ms/, (m) => ({ title: `Could not connect within ${seconds(m[1])}`, hint: 'The server may be down, or a firewall blocks the connection.', links: [NETWORK, TIMEOUT] })],
  [/timeout of (\d+)ms exceeded/, (m) => ({ title: `No response within ${seconds(m[1])}`, hint: 'The server is slow or stuck. A longer timeout can be set in the Settings tab of the request.', links: [TIMEOUT] })],
  [/ETIMEDOUT/, () => ({ title: 'Could not connect in time', hint: 'The server may be down, or a firewall blocks the connection.', links: [NETWORK] })],
  [/certificate has expired/i, () => ({ title: 'The certificate of the server has expired', hint: 'The server needs a new certificate. For a server you trust, SSL verification can be turned off in the Settings tab of the request.', links: [SSL] })],
  [/does not match certificate's altnames/i, () => ({ title: 'The certificate belongs to another host name', hint: 'Check the host name in the URL. For a server you trust, SSL verification can be turned off in the Settings tab of the request.', links: [SSL] })],
  [/self.signed certificate|unable to (verify the first certificate|get (local )?issuer certificate)/i, () => ({ title: 'The certificate of the server is not trusted', hint: 'Add the CA certificate of your company or server. For a server you trust, SSL verification can also be turned off in the Settings tab of the request.', links: [CERTIFICATES, SSL] })],
  [/wrong version number|packet length too long/i, () => ({ title: 'The server does not use HTTPS on this port', hint: 'Try http:// instead of https://, or check the port.', links: [] })],
  [/alert (certificate required|bad certificate|handshake failure)|handshake failure/i, () => ({ title: 'The server refused the secure connection', hint: 'It may require a client certificate.', links: [CERTIFICATES] })],
  [/Unsupported protocol (\S+?):?$/, (m) => ({ title: `${m[1]}:// is not supported`, hint: 'Use http:// or https://.', links: [] })],
  [/Invalid URL/, () => ({ title: 'The URL is not valid', hint: 'It must be complete, for example https://api.example.com/users.', links: [] })],
  [/maximum number of redirects/i, () => ({ title: 'Too many redirects', hint: 'The server may redirect in a circle. Following redirects can be turned off in the Settings tab of the request.', links: [] })],
  [/socket hang up|ECONNRESET|aborted|EPIPE/i, () => ({ title: 'The server closed the connection without answering', hint: 'It may have crashed, or expect https:// instead of http://.', links: [] })],
]

/** `unresolved` are the {{variables}} without a value that were in the request. */
export function explainFailure(message: string, unresolved: string[] = []): Failure {
  const error = message.replace(/^(Error|AxiosError): /, '')
  let failure: Failure = { title: 'The request could not be sent', hint: error, links: [] }
  for (const [pattern, explain] of RULES) {
    const match = error.match(pattern)
    if (match) { failure = explain(match); break }
  }
  if (unresolved.length === 0 || failure.title === 'Request cancelled') return failure

  const names = unresolved.join(', ')
  const links: FailureLink[] = [{ label: 'Define in the environment', to: 'environment' }, { label: 'Global variables', to: 'variables' }]
  const one = unresolved.length === 1
  // Without a value, the placeholder itself ends up in the URL
  if (/Invalid URL|\{\{|%7B%7B|Unsupported protocol/i.test(error)) {
    return { title: `${names} ${one ? 'has' : 'have'} no value`, hint: `Define ${one ? 'it' : 'them'} in the active environment, the collection or the global variables, or choose another environment.`, links }
  }
  return { ...failure, hint: [failure.hint, `${names} also ${one ? 'has' : 'have'} no value.`].filter(Boolean).join(' '), links: [...links, ...failure.links] }
}
