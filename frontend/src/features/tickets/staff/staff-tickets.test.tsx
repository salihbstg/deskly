import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import type { StaffRole } from '@/features/auth/types'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { apiError, mockMe, principals, signIn } from '@/test/session'
import {
  detail,
  EMPLOYEE,
  mockStaffLists,
  paginated,
  summary,
  TICKET_ID,
} from '@/test/tickets'

const TICKET_PATH = `/app/tickets/${TICKET_ID}`

function open(path: string, role: StaffRole = 'EMPLOYEE') {
  signIn('staff')
  mockMe(() => Response.json(principals.staff(role)))
  return renderApp(path)
}

/** GET yanıtı her seferinde güncel veriyi döner. */
function mockDetail(initial = detail()) {
  const state = { ticket: initial, reads: 0 }
  server.use(
    http.get('*/api/tickets/:id', () => {
      state.reads++
      return HttpResponse.json(state.ticket)
    }),
  )
  return state
}

const button = (name: string | RegExp) => screen.findByRole('button', { name })

describe('panel', () => {
  it('Founder: backend toplamlarını ve atanmamış sayısını gösterir', async () => {
    const queries = mockStaffLists((query) =>
      paginated([summary()], { total: query.get('status') === 'OPEN' ? 7 : 2 }),
    )
    open('/app', 'FOUNDER')

    const counts = await screen.findByRole('list', { name: 'Talep sayıları' })
    await within(counts).findByText('7')
    expect(within(counts).getByRole('link', { name: /Atanmamış/ })).toBeVisible()
    expect(screen.queryByText('Bana atanan son talepler')).toBeNull()
    expect(queries.some((q) => q.get('assigneeId') === 'u1')).toBe(false)
  })

  it('Employee: kendisine atananları ayrıca listeler', async () => {
    const queries = mockStaffLists()
    open('/app')

    expect(
      await screen.findByRole('list', { name: 'Bana atanan son talepler' }),
    ).toBeVisible()
    expect(screen.queryByText(/Atanmamış \(tüm/)).toBeNull()
    expect(queries.some((q) => q.get('assigneeId') === 'u1')).toBe(true)
  })

  it('hata durumunda tekrar deneme sunar', async () => {
    mockStaffLists(() => apiError(500, 'INTERNAL_SERVER_ERROR'))
    open('/app')

    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(
      'mesaj INTERNAL_SERVER_ERROR',
    )
    expect(screen.getAllByRole('button', { name: 'Tekrar dene' })[0]).toBeVisible()
  })
})

describe('talep listesi', () => {
  it('filtreleri sorguya çevirir ve temizler', async () => {
    const queries = mockStaffLists()
    const router = open('/app/tickets')
    await screen.findByRole('link', { name: /Fatura hatası/ })

    await userEvent.click(screen.getByRole('combobox', { name: 'Durum' }))
    await userEvent.click(screen.getByRole('option', { name: 'İşlemde' }))
    await userEvent.type(screen.getByLabelText('Konu'), 'fatura')
    await userEvent.type(screen.getByLabelText('Başlangıç tarihi'), '2026-12-01')
    await userEvent.type(screen.getByLabelText('Bitiş tarihi'), '2026-12-01')
    await userEvent.click(screen.getByRole('button', { name: 'Ara' }))

    await waitFor(() => expect(queries.at(-1)?.get('subject')).toBe('fatura'))
    const last = queries.at(-1)!
    expect(last.get('status')).toBe('IN_PROGRESS')
    // Aynı gün seçilince aralık tam bir gündür.
    expect(
      Date.parse(last.get('createdTo')!) - Date.parse(last.get('createdFrom')!),
    ).toBe(24 * 3_600_000)

    await userEvent.click(
      screen.getByRole('button', { name: 'Filtreleri temizle' }),
    )
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(screen.getByLabelText('Konu')).toHaveValue('')
  })

  it('sayfalar arasında gezinir', async () => {
    const queries = mockStaffLists((query) => {
      const page = Number(query.get('page'))
      return paginated([summary({ subject: `Sayfa ${page} talebi` })], {
        page,
        total: 11,
        totalPages: 2,
      })
    })
    open('/app/tickets')

    await screen.findByText('Sayfa 1 talebi')
    await userEvent.click(screen.getByRole('button', { name: 'Sonraki' }))
    expect(await screen.findByText('Sayfa 2 talebi')).toBeVisible()
    expect(queries.at(-1)?.get('page')).toBe('2')
    expect(screen.getByRole('button', { name: 'Sonraki' })).toBeDisabled()
  })

  it('boş sonuç durumunu gösterir', async () => {
    mockStaffLists(() => paginated([], { totalPages: 0 }))
    open('/app/tickets')
    expect(await screen.findByText('Talep bulunamadı')).toBeVisible()
  })

  it('yüklenme ve hata durumunu gösterir', async () => {
    mockStaffLists(() => apiError(400, 'VALIDATION_ERROR'))
    open('/app/tickets')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj VALIDATION_ERROR',
    )
  })

  it('detaya geçer', async () => {
    mockStaffLists()
    mockDetail()
    const router = open('/app/tickets')
    await userEvent.click(
      await screen.findByRole('link', { name: /Fatura hatası/ }),
    )
    expect(
      await screen.findByText('Faturam yanlış görünüyor.'),
    ).toBeVisible()
    expect(router.state.location.pathname).toBe(TICKET_PATH)
  })
})

describe('talep ayrıntısı', () => {
  it('bilgileri ve mesajları gösterir', async () => {
    mockStaffLists()
    mockDetail()
    open(TICKET_PATH)

    const info = await screen.findByRole('complementary', {
      name: 'Talep bilgileri',
    })
    expect(info).toHaveTextContent('Alan Turing')
    expect(info).toHaveTextContent('Fatura')
    expect(info).toHaveTextContent('Atanmamış')
    expect(screen.getByText(/Talep açıklaması/)).toBeVisible()
  })

  it('bulunamayan talebi açıklar', async () => {
    server.use(
      http.get('*/api/tickets/:id', () => apiError(404, 'RESOURCE_NOT_FOUND')),
    )
    open(TICKET_PATH)
    expect(await screen.findByText('Talep bulunamadı')).toBeVisible()
  })

  it('eki oturum token\'ıyla indirir', async () => {
    mockStaffLists()
    mockDetail()
    let authorization: string | null = null
    server.use(
      http.get('*/api/tickets/:id/attachments/:attachmentId', ({ request }) => {
        authorization = request.headers.get('Authorization')
        return new HttpResponse('veri')
      }),
    )
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})
    open(TICKET_PATH, 'FOUNDER')

    await userEvent.click(await button(/fatura\.pdf/))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(authorization).toMatch(/^Bearer /)
  })

  it('Founder yazamaz ve talebi yönetemez', async () => {
    mockStaffLists()
    mockDetail()
    open(TICKET_PATH, 'FOUNDER')

    expect(await screen.findByText(/yalnızca okur/)).toBeVisible()
    expect(screen.queryByLabelText('Yanıtınız')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Gönder' })).toBeNull()
    expect(screen.queryByLabelText('Çalışan ata')).toBeNull()
    expect(screen.queryByRole('button', { name: /^(İşlemde|Çözüldü|Kapalı) yap$/ })).toBeNull()
  })

  it('kapalı talepte mesaj ve yönetim kapalıdır', async () => {
    mockStaffLists()
    mockDetail(detail({ status: 'CLOSED' }))
    open(TICKET_PATH)

    expect(await screen.findByText(/yeni mesaj gönderilemez/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /^(İşlemde|Çözüldü|Kapalı) yap$/ })).toBeNull()
  })
})

describe('atama geçmişi', () => {
  const ayse = { id: 'u3', fullName: 'Ayşe Yılmaz' }
  const history = () => screen.findByRole('list', { name: 'Atama geçmişi' })
  const entry = {
    previousAssignee: null,
    newAssignee: EMPLOYEE,
    assignedBy: null,
    method: 'AUTO' as const,
    reason: 'NEW_TICKET' as const,
    createdAt: '2026-12-10T09:00:00.000Z',
  }

  it('Founder olayları sırayla ve salt okunur görür', async () => {
    mockStaffLists()
    mockDetail(
      detail({
        assignmentHistory: [
          entry,
          {
            previousAssignee: EMPLOYEE,
            newAssignee: ayse,
            assignedBy: null,
            method: 'MANUAL',
            reason: 'MANUAL',
            createdAt: '2026-12-11T09:00:00.000Z',
          },
          {
            ...entry,
            previousAssignee: ayse,
            newAssignee: null,
            reason: 'ASSIGNEE_DEACTIVATED',
            createdAt: '2026-12-12T09:00:00.000Z',
          },
        ],
      }),
    )
    open(TICKET_PATH, 'FOUNDER')

    const items = within(await history()).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('Önceki: Atanmamış → Yeni: Grace Hopper')
    expect(items[0]).toHaveTextContent('Sistem (otomatik)')
    expect(items[0]).toHaveTextContent('10 Ara 2026')
    expect(items[1]).toHaveTextContent('Yeniden atandı')
    expect(items[1]).toHaveTextContent('İşlemi yapan: Bilinmiyor')
    expect(items[2]).toHaveTextContent('Atama kaldırıldı')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('boş geçmişi açıklar', async () => {
    mockStaffLists()
    mockDetail()
    open(TICKET_PATH, 'FOUNDER')
    expect(await screen.findByText('Henüz atama kaydı yok.')).toBeVisible()
  })

  it('API hatasında geçmiş yerine hata gösterir', async () => {
    mockStaffLists()
    server.use(
      http.get('*/api/tickets/:id', () => apiError(500, 'INTERNAL_ERROR')),
    )
    open(TICKET_PATH, 'FOUNDER')
    expect(await button('Tekrar dene')).toBeVisible()
    expect(screen.queryByText('Atama geçmişi')).toBeNull()
  })

  it('başka talebe geçince eski geçmişi göstermez', async () => {
    mockStaffLists()
    const other = '33333333-3333-4333-8333-333333333333'
    server.use(
      http.get('*/api/tickets/:id', ({ params }) =>
        HttpResponse.json(
          params.id === other
            ? detail({ id: other, subject: 'Diğer talep' })
            : detail({ assignmentHistory: [entry] }),
        ),
      ),
    )
    const router = open(TICKET_PATH, 'FOUNDER')
    await history()

    await act(() => router.navigate(`/app/tickets/${other}`))

    expect(await screen.findByText('Henüz atama kaydı yok.')).toBeVisible()
    expect(screen.queryByRole('list', { name: 'Atama geçmişi' })).toBeNull()
  })

  it('Employee için bölüm eklenmez', async () => {
    mockStaffLists()
    mockDetail(detail({ assignmentHistory: [entry] }))
    open(TICKET_PATH)
    await screen.findByLabelText('Talep bilgileri')
    expect(screen.queryByText('Atama geçmişi')).toBeNull()
  })
})

describe('mesaj gönderme', () => {
  function mockSend(respond: () => Response | Promise<Response>) {
    const bodies: unknown[] = []
    server.use(
      http.post('*/api/tickets/:id/messages', async ({ request }) => {
        bodies.push(await request.json())
        return respond()
      }),
    )
    return bodies
  }

  async function type(text: string) {
    await userEvent.type(await screen.findByLabelText('Yanıtınız'), text)
  }

  it('bir kez gönderir, düğmeyi kilitler, geçmişi yeniler', async () => {
    mockStaffLists()
    const state = mockDetail()
    let release = () => {}
    const bodies = mockSend(async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return HttpResponse.json({}, { status: 201 })
    })
    open(TICKET_PATH)

    await type('  Kontrol ediyoruz.  ')
    const send = await button('Gönder')
    await userEvent.dblClick(send)
    await waitFor(() => expect(send).toBeDisabled())
    const reads = state.reads
    release()

    expect(await screen.findByText('Mesaj gönderildi.')).toBeVisible()
    expect(bodies).toEqual([{ content: 'Kontrol ediyoruz.' }])
    expect(state.reads).toBeGreaterThan(reads)
    expect(screen.getByLabelText('Yanıtınız')).toHaveValue('')
  })

  it('boş mesaj göndermez', async () => {
    mockStaffLists()
    mockDetail()
    const bodies = mockSend(() => HttpResponse.json({}, { status: 201 }))
    open(TICKET_PATH)

    await userEvent.click(await button('Gönder'))
    expect(await screen.findByText('Mesaj boş bırakılamaz.')).toBeVisible()
    expect(bodies).toHaveLength(0)
  })

  it('rate limit süresini gösterir, taslağı korur, tekrar denemez', async () => {
    mockStaffLists()
    mockDetail()
    const bodies = mockSend(() => {
      const response = apiError(429, 'RATE_LIMIT_EXCEEDED')
      response.headers.set('Retry-After', '42')
      return response
    })
    open(TICKET_PATH)

    await type('Merhaba')
    await userEvent.click(await button('Gönder'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '42 saniye sonra',
    )
    expect(screen.getByLabelText('Yanıtınız')).toHaveValue('Merhaba')
    expect(bodies).toHaveLength(1)
  })

  it('sunucu hatasında sonucun belirsiz olduğunu söyler', async () => {
    mockStaffLists()
    mockDetail()
    mockSend(() => apiError(500, 'STORAGE_UNAVAILABLE'))
    open(TICKET_PATH)

    await type('Merhaba')
    await userEvent.click(await button('Gönder'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'gönderilmiş olabilir',
    )
  })

  it('dosyayı multipart olarak gönderir', async () => {
    mockStaffLists()
    mockDetail()
    // jsdom Blob'u node fetch'ten geçemediği için gönderim burada yakalanır.
    const original = globalThis.fetch
    let body: FormData | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (!(init?.body instanceof FormData)) return original(input, init)
      body = init.body
      return Promise.resolve(Response.json({}, { status: 201 }))
    })
    open(TICKET_PATH)

    await type('Ektedir')
    await userEvent.upload(
      screen.getByLabelText('Dosyalar (isteğe bağlı)'),
      new File(['x'], 'not.txt', { type: 'text/plain' }),
    )
    await userEvent.click(await button('Gönder'))

    await screen.findByText('Mesaj gönderildi.')
    expect(body?.get('content')).toBe('Ektedir')
    expect((body?.get('files') as File).name).toBe('not.txt')
  })

  it('ticket başına dosya sınırını uygular', async () => {
    mockStaffLists()
    mockDetail()
    open(TICKET_PATH)

    // Talepte zaten bir ek var; üç yeni dosya sınırı aşar.
    await userEvent.upload(
      await screen.findByLabelText('Dosyalar (isteğe bağlı)'),
      ['a', 'b', 'c'].map((name) => new File(['x'], `${name}.txt`)),
    )
    expect(await screen.findByText(/en fazla 2 dosya daha/)).toBeVisible()
  })
})

describe('Employee ticket yönetimi', () => {
  function mockPatch(
    action: 'status' | 'assignment',
    respond: (body: unknown) => Response,
  ) {
    const bodies: unknown[] = []
    server.use(
      http.patch(`*/api/tickets/:id/${action}`, async ({ request }) => {
        const body = await request.json()
        bodies.push(body)
        return respond(body)
      }),
    )
    return bodies
  }

  it('çalışan atar', async () => {
    mockStaffLists()
    const state = mockDetail()
    const bodies = mockPatch('assignment', () => {
      state.ticket = detail({ assignee: EMPLOYEE })
      return HttpResponse.json({})
    })
    open(TICKET_PATH)

    await userEvent.click(
      await screen.findByRole('combobox', { name: 'Çalışan ata' }),
    )
    await userEvent.click(
      await screen.findByRole('option', { name: EMPLOYEE.fullName }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Ata' }))

    expect(await screen.findByText('Atama güncellendi.')).toBeVisible()
    expect(bodies).toEqual([{ employeeId: EMPLOYEE.id }])
  })

  it('işleme alır; kapatma onay ister', async () => {
    mockStaffLists()
    const state = mockDetail()
    const bodies = mockPatch('status', (body) => {
      state.ticket = detail(body as { status: 'IN_PROGRESS' | 'CLOSED' })
      return HttpResponse.json({})
    })
    open(TICKET_PATH)

    await userEvent.click(await button('İşlemde yap'))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'İşlemde yap' })).toBeNull(),
    )

    await userEvent.click(screen.getByRole('button', { name: 'Kapalı yap' }))
    expect(bodies).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Onayla' }))

    expect(await screen.findByText(/yeni mesaj gönderilemez/)).toBeVisible()
    expect(bodies).toEqual([{ status: 'IN_PROGRESS' }, { status: 'CLOSED' }])
  })

  it('geçersiz geçiş hatasını gösterir', async () => {
    mockStaffLists()
    mockDetail()
    mockPatch('status', () => apiError(409, 'INVALID_STATUS_TRANSITION'))
    open(TICKET_PATH)

    await userEvent.click(await button('İşlemde yap'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj INVALID_STATUS_TRANSITION',
    )
  })
})
