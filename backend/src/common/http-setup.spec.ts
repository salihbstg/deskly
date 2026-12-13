import { parseCorsOrigins, parseTrustProxy } from './http-setup.js';

describe('HTTP yapılandırması', () => {
  it('TRUST_PROXY güvenli varsayılan ve açık değerler', () => {
    for (const off of [undefined, '', ' ', '0', 'false']) {
      expect(parseTrustProxy(off)).toBe(false);
    }
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback, 10.0.0.0/8')).toEqual([
      'loopback',
      '10.0.0.0/8',
    ]);
  });

  it.each([
    'true',
    '*',
    '0.0.0.0/0',
    '::/0',
    '999',
    'proxy.local',
    '1.2.3.4/x',
  ])('TRUST_PROXY=%s reddedilir', (value) => {
    expect(() => parseTrustProxy(value)).toThrow('TRUST_PROXY');
  });

  it('CORS_ORIGINS yalnızca tam origin kabul eder', () => {
    expect(parseCorsOrigins(undefined)).toEqual([]);
    expect(
      parseCorsOrigins('https://a.example, http://localhost:5173'),
    ).toEqual(['https://a.example', 'http://localhost:5173']);
    for (const bad of ['*', 'https://a.example/', 'a.example']) {
      expect(() => parseCorsOrigins(bad)).toThrow('CORS_ORIGINS');
    }
  });
});
