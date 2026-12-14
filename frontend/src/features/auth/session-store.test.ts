import { describe, expect, it, vi } from 'vitest'

import { COMPANY_ID, makeToken } from '@/test/session'

import { sessionStore, tokenKey } from './session-store'

const past = () => Math.floor(Date.now() / 1000) - 1

describe('sessionStore', () => {
  it('her oturum türünü ayrı anahtarda saklar', () => {
    const staff = makeToken('staff')
    const guest = makeToken('guest')
    sessionStore.set('staff', staff)
    sessionStore.set('guest', guest)

    expect(localStorage.getItem('deskly.token.staff')).toBe(staff)
    expect(localStorage.getItem('deskly.token.guest')).toBe(guest)
    expect(sessionStore.getToken('customer')).toBeNull()
    sessionStore.clear('staff')
    expect(sessionStore.getToken('staff')).toBeNull()
    expect(sessionStore.getToken('guest')).toBe(guest)
    expect(sessionStore.lastCompanyId('staff')).toBe(COMPANY_ID)
  })

  it('başka türün, süresi dolmuş veya bozuk token kabul edilmez', () => {
    for (const token of [
      makeToken('customer'),
      makeToken('staff', { exp: past() }),
      'bozuk',
      'a.b.c',
    ]) {
      expect(() => sessionStore.set('staff', token)).toThrow('Oturum açılamadı')
    }
    expect(localStorage.getItem(tokenKey('staff'))).toBeNull()
  })

  it('süresi dolan token peek ile görünmez, getToken ile silinir', () => {
    localStorage.setItem(tokenKey('staff'), makeToken('staff', { exp: past() }))

    expect(sessionStore.peek('staff')).toBeNull()
    expect(localStorage.getItem(tokenKey('staff'))).not.toBeNull()
    expect(sessionStore.getToken('staff')).toBeNull()
    expect(localStorage.getItem(tokenKey('staff'))).toBeNull()
  })

  it('clearIfCurrent yeni açılan oturumu silmez', () => {
    const old = makeToken('staff', { sub: 'eski' })
    const fresh = makeToken('staff', { sub: 'yeni' })
    sessionStore.set('staff', fresh)
    const listener = vi.fn()
    const unsubscribe = sessionStore.subscribe(listener)

    sessionStore.clearIfCurrent('staff', old)
    expect(sessionStore.getToken('staff')).toBe(fresh)
    expect(listener).not.toHaveBeenCalled()

    sessionStore.clearIfCurrent('staff', fresh)
    sessionStore.clearIfCurrent('staff', fresh)
    expect(listener).toHaveBeenCalledExactlyOnceWith('staff')
    unsubscribe()
  })

  it('diğer sekmedeki değişikliği bildirir', () => {
    const listener = vi.fn()
    const unsubscribe = sessionStore.subscribe(listener)

    window.dispatchEvent(
      new StorageEvent('storage', { key: tokenKey('customer') }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: 'baska' }))
    expect(listener).toHaveBeenCalledExactlyOnceWith('customer')
    unsubscribe()
  })
})
