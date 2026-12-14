import { describe, expect, it } from 'vitest'

import { attachmentError, MAX_FILE_BYTES } from './attachments'

const file = (name: string, size = 1) =>
  Object.defineProperty(new File(['x'], name), 'size', { value: size })

describe('attachmentError', () => {
  it('izin verilen dosyaları sınırlar içinde kabul eder', () => {
    expect(attachmentError([])).toBeNull()
    expect(
      attachmentError([
        file('a.PNG', MAX_FILE_BYTES),
        file('b.jpeg', MAX_FILE_BYTES),
        file('c.txt'),
      ]),
    ).toBeNull()
  })

  it.each([
    [[file('a.exe')], 'yalnızca PNG'],
    [[file('uzantisiz')], 'yalnızca PNG'],
    [[file('a.pdf', 0)], 'dosya boş'],
    [[file('a.pdf', MAX_FILE_BYTES + 1)], '10 MB'],
    [[1, 2, 3, 4].map((n) => file(`${n}.txt`)), 'En fazla 3'],
    [[1, 2, 3].map((n) => file(`${n}.pdf`, 8_000_000)), '20 MiB'],
  ])('%# reddeder', (files, message) => {
    expect(attachmentError(files)).toContain(message)
  })
})
