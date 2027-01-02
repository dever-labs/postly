import { describe, expect, it } from 'vitest'
import { explainFailure } from '../explainFailure'

describe('explainFailure', () => {
  it.each([
    ['connect ECONNREFUSED 127.0.0.1:9', /connect to 127\.0\.0\.1:9\. Is the server running/, []],
    ['ECONNREFUSED', /connect to the server/, []],
    ['getaddrinfo ENOTFOUND no-such.invalid', /find the server no-such\.invalid/, ['network']],
    ['getaddrinfo EAI_AGAIN x', /look up/, ['network']],
    ['timeout of 30000ms exceeded', /No response within 30 s/, ['general']],
    ['Connect timeout: no connection after 1500ms', /connect within 1\.5 s/, ['network', 'general']],
    ['certificate has expired', /expired/, ['general']],
    ['self-signed certificate in certificate chain', /not trusted/, ['certificates', 'general']],
    ['unable to verify the first certificate', /not trusted/, ['certificates', 'general']],
    ["Hostname/IP does not match certificate's altnames: Host: a. is not in the cert's altnames", /another host name/, ['general']],
    ['write EPROTO 60:error:0A00010B:SSL routines:tls_validate_record_header:wrong version number:x', /does not use HTTPS/, []],
    ['Could not reach proxy http://p:1 (connect ECONNREFUSED 1.2.3.4:1). Check the proxy address', /reach the proxy/, ['network']],
    ['Proxy http://p:1 requires authentication. Check the username', /proxy requires/, ['network']],
    ['Invalid URL', /not valid/, []],
    ['Unsupported protocol ftp:', /^ftp:\/\/ is not supported/, []],
    ['socket hang up', /closed the connection/, []],
    ['canceled', /cancelled/, []],
  ])('%s', (message, title, links) => {
    const failure = explainFailure(message)
    expect(failure.title).toMatch(title)
    expect(failure.links.map((l) => l.to)).toEqual(links)
  })

  it('shows messages it does not know as they are', () => {
    expect(explainFailure('Error: something odd')).toEqual({ title: 'The request could not be sent', hint: 'something odd', links: [] })
  })

  it('names variables without a value when they end up in the URL', () => {
    for (const message of ['Invalid URL', 'getaddrinfo ENOTFOUND {{host}}']) {
      const failure = explainFailure(message, ['{{HOST}}'])
      expect(failure.title).toBe('{{HOST}} has no value')
      expect(failure.links[0].to).toBe('environment')
    }
  })

  it('mentions them with other failures, but not when cancelled', () => {
    const failure = explainFailure('socket hang up', ['{{A}}', '{{B}}'])
    expect(failure.title).toMatch(/closed the connection/)
    expect(failure.hint).toMatch(/\{\{A\}\}, \{\{B\}\} also have no value/)
    expect(explainFailure('canceled', ['{{A}}']).links).toEqual([])
  })
})
