import { describe, expect, it } from 'vitest'

import { resolveApiBaseUrl } from './base-url'

const dev = { production: false }
const prod = { production: true }

describe('resolveApiBaseUrl', () => {
  it('boşsa /api kullanır ve sondaki / işaretini atar', () => {
    expect(resolveApiBaseUrl(undefined, prod)).toBe('/api')
    expect(resolveApiBaseUrl('  ', dev)).toBe('/api')
    expect(resolveApiBaseUrl('/api/', dev)).toBe('/api')
    expect(resolveApiBaseUrl('https://api.ornek.com/', prod)).toBe(
      'https://api.ornek.com',
    )
  })

  it('düz http adresine production dışında veya yerelde izin verir', () => {
    expect(resolveApiBaseUrl('http://api.ornek.com', dev)).toBe(
      'http://api.ornek.com',
    )
    expect(resolveApiBaseUrl('http://localhost:3000', prod)).toBe(
      'http://localhost:3000',
    )
    expect(() => resolveApiBaseUrl('http://api.ornek.com', prod)).toThrow(
      'https',
    )
  })

  it.each([
    'api',
    '//evil.test',
    '/\\evil.test',
    '/api?x=1',
    'ftp://api.ornek.com',
    'https://kullanici:parola@api.ornek.com',
    'https://api.ornek.com?x=1',
  ])('%s değerini reddeder', (value) => {
    expect(() => resolveApiBaseUrl(value, dev)).toThrow('VITE_API_URL')
  })
})
