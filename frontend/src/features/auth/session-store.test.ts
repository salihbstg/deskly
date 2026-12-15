import { describe, expect, it, vi } from 'vitest'

import { COMPANY_ID, makeToken } from '@/test/session'

import { hintKey, sessionStore } from './session-store'

const past = () => Math.floor(Date.now() / 1000) - 1

describe('sessionStore', () => {
  it('access token depoya yazılmaz; her tür ayrıdır', () => {
    const staff = makeToken('staff')
    const guest = makeToken('guest')
    sessionStore.set('staff', staff)
    sessionStore.set('guest', guest)

    const stored = Object.values({ ...localStorage })
    expect(stored).not.toContain(staff)
    expect(stored).not.toContain(guest)
    expect(sessionStore.peek('customer')).toBeNull()
    sessionStore.clear('staff')
    expect(sessionStore.peek('staff')).toBeNull()
    expect(sessionStore.hint('staff')).toBeNull()
    expect(sessionStore.peek('guest')).toBe(guest)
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
    expect(sessionStore.hint('staff')).toBeNull()
  })

  it('aynı oturumun yenilenmesi dinleyicileri uyarmaz', () => {
    sessionStore.set('staff', makeToken('staff'))
    const listener = vi.fn()
    const unsubscribe = sessionStore.subscribe(listener)

    const renewed = makeToken('staff', { exp: past() + 7200 })
    sessionStore.set('staff', renewed)
    expect(sessionStore.peek('staff')).toBe(renewed)
    expect(listener).not.toHaveBeenCalled()

    sessionStore.set('staff', makeToken('staff', { sub: 'u2' }))
    expect(listener).toHaveBeenCalledExactlyOnceWith('staff')
    unsubscribe()
  })

  it('clearIfCurrent yeni açılan oturumu silmez', () => {
    const old = makeToken('staff', { sub: 'eski' })
    const fresh = makeToken('staff', { sub: 'yeni' })
    sessionStore.set('staff', fresh)
    const listener = vi.fn()
    const unsubscribe = sessionStore.subscribe(listener)

    sessionStore.clearIfCurrent('staff', old)
    expect(sessionStore.peek('staff')).toBe(fresh)
    expect(listener).not.toHaveBeenCalled()

    sessionStore.clearIfCurrent('staff', fresh)
    sessionStore.clearIfCurrent('staff', fresh)
    expect(listener).toHaveBeenCalledExactlyOnceWith('staff')
    unsubscribe()
  })

  it('diğer sekmede değişen oturumun token’ını kullanmaz', () => {
    sessionStore.set('customer', makeToken('customer'))
    const listener = vi.fn()
    const unsubscribe = sessionStore.subscribe(listener)

    localStorage.setItem(hintKey('customer'), 'baska:u9')
    window.dispatchEvent(
      new StorageEvent('storage', { key: hintKey('customer') }),
    )
    window.dispatchEvent(new StorageEvent('storage', { key: 'baska' }))

    expect(listener).toHaveBeenCalledExactlyOnceWith('customer')
    expect(sessionStore.peek('customer')).toBeNull()
    expect(sessionStore.hint('customer')).toBe('baska:u9')
    unsubscribe()
  })

  it('önceki sürümün localStorage token’ını siler', async () => {
    localStorage.setItem('deskly.token.staff', 'eski')
    vi.resetModules()
    await import('./session-store')
    expect(localStorage.getItem('deskly.token.staff')).toBeNull()
  })
})
