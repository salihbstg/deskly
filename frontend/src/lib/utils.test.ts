import { describe, expect, it } from 'vitest'

import { cn } from './utils'

describe('cn', () => {
  it('koşullu ve boş değerleri birleştirir', () => {
    const hidden = false as boolean
    expect(cn('a', hidden && 'b', undefined, ['c', { d: true, e: false }])).toBe(
      'a c d',
    )
  })

  it('çakışan Tailwind sınıflarında sonuncuyu bırakır', () => {
    expect(cn('px-2 text-sm', 'px-4')).toBe('text-sm px-4')
    expect(cn('bg-primary', 'bg-success')).toBe('bg-success')
  })
})
