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

  it('şirket kaydı hesap girişinden sonra dönüş yolu olamaz', () => {
    expect(safeReturnTo('/register', 'account')).toBe('/select')
    expect(safeReturnTo('/register/x', 'account')).toBe('/select')
    expect(safeReturnTo('/register', 'staff')).toBe('/app')
  })

  it('eski /register kaydı girişten sonra şirket seçimine gider', () => {
    rememberReturnTo('account', '/register')
    expect(consumeReturnTo('account')).toBe('/select')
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

describe('bildirim hedefi', () => {
  it('yalnızca hesap dönüşünde talep bağlantısına izin verir', () => {
    expect(safeReturnTo('/c/a/staff/tickets/t', 'account')).toBe(
      '/c/a/staff/tickets/t',
    )
    for (const path of [
      '//kotu.example/c/a/tickets/t',
      '/c/a/guest/tickets/t',
      '/c/a/tickets/t/../../login',
      '/c/a/access',
    ]) {
      expect(safeReturnTo(path, 'account')).toBe('/select')
    }
    expect(safeReturnTo('/c/a/tickets/t', 'customer')).toBe('/portal')
  })
})
