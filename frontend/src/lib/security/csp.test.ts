import { describe, expect, it } from 'vitest'

import nginx from '../../../deploy/nginx.example.conf?raw'
import dockerNginx from '../../../nginx.conf?raw'
import html from '../../../index.html?raw'
import { buildCsp } from './csp'

describe('CSP', () => {
  it('script için yalnızca kendi origin\'ine izin verir', () => {
    const policy = buildCsp('/api', { reportOnly: false })
    expect(policy).toContain("script-src 'self';")
    expect(policy).not.toContain('unsafe-eval')
    expect(policy).toContain("connect-src 'self';")
    expect(policy).toContain("frame-ancestors 'none'")
  })

  it('API ayrı adresteyse yalnızca o origin\'i ekler', () => {
    expect(
      buildCsp('https://api.ornek.com/v1', { reportOnly: true }),
    ).toContain("connect-src 'self' https://api.ornek.com;")
  })

  it('örnek Nginx politikası kodla aynıdır', () => {
    expect(nginx).toContain(
      `Content-Security-Policy-Report-Only "${buildCsp('/api', { reportOnly: true })}" always;`,
    )
  })

  it('Docker Nginx politikası zorlayıcıdır ve kodla aynıdır', () => {
    expect(dockerNginx).toContain(
      `add_header Content-Security-Policy "${buildCsp('/api', { reportOnly: false })}" always;`,
    )
    expect(dockerNginx).not.toContain('Report-Only')
  })

  it('index.html inline script ve dış kaynak içermez', () => {
    const scripts = html.match(/<script\b[^>]*>/g) ?? []
    expect(scripts).toHaveLength(1)
    expect(scripts[0]).toContain('src="/src/main.tsx"')
    expect(html).not.toMatch(/(src|href)="https?:/)
  })
})
