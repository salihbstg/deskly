import { describe, expect, it, vi } from 'vitest'

import { consumeReturnTo, rememberReturnTo, safeReturnTo } from './return-to'

describe('returnTo', () => {
  it('oturumun alanındaki uygulama içi yolu korur', () => {
    expect(safeReturnTo('/app/tickets/1?page=2#x', 'staff')).toBe(
      '/app/tickets/1?page=2',
    )
    expect(safeReturnTo('/portal', 'customer')).toBe('/portal')
  })

  it.each([
    'https://evil.test/app',
    '//evil.test/app',
    '/\\evil.test/app',
    '/\t/evil.test/app',
    'javascript:alert(1)',
    '/app/../auth/verify',
    '/app/%2e%2e/register',
    '/app/..//evil.test',
    '/appx',
    '/portal',
    undefined,
  ])('%j için ana sayfaya döner', (value) => {
    expect(safeReturnTo(value, 'staff')).toBe('/app')
  })

  it('şirket kaydı yalnızca hesap oturumunun dönüş yoludur', () => {
    expect(safeReturnTo('/register', 'account')).toBe('/register')
    expect(safeReturnTo('/register/x', 'account')).toBe('/account')
    expect(safeReturnTo('/register', 'staff')).toBe('/app')
  })

  it('kayıt bir kez kullanılır ve bir saat sonra geçersizdir', () => {
    rememberReturnTo('staff', '/app/team')
    expect(consumeReturnTo('staff')).toBe('/app/team')
    expect(consumeReturnTo('staff')).toBe('/app')

    vi.useFakeTimers()
    rememberReturnTo('staff', '/app/team')
    vi.advanceTimersByTime(61 * 60_000)
    expect(consumeReturnTo('staff')).toBe('/app')
    vi.useRealTimers()
  })
})
