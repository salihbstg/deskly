import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { sessionClients } from '@/features/auth/clients'
import { sessionStore } from '@/features/auth/session-store'
import { renderApp } from '@/test/render-app'
import {
  mockMe,
  makeToken,
  principals,
  signIn,
  apiError,
} from '@/test/session'
import { server } from '@/test/server'
import { myMessage, mockRequester, myTicket } from '@/test/requester'
import { paginated } from '@/test/tickets'

function open(path: string, type: 'customer' | 'guest' = 'customer') {
  signIn(type)
  mockMe(() => Response.json(principals[type]()))
  return renderApp(path)
}

const reply = () => screen.findByLabelText('Yanıtınız')
const send = () => screen.getByRole('button', { name: 'Gönder' })

function mockSend(respond: () => Response) {
  const bodies: unknown[] = []
  server.use(
    http.post('*/api/my/tickets/:id/messages', async ({ request }) => {
      bodies.push(await request.json())
      return respond()
    }),
  )
  return bodies
}
const created = () => HttpResponse.json({}, { status: 201 })

describe('müşteri portalı', () => {
  it('ana sayfa açık talebi gösterir ve yeni talep sunmaz', async () => {
    mockRequester()
    open('/portal')

    expect(
      await screen.findByRole('list', { name: 'Devam eden talepler' }),
    ).toHaveTextContent('Fatura hatası')
    expect(screen.queryByRole('link', { name: /Yeni talep oluştur/ })).toBeNull()
  })

  it('yalnız kapalı talep varsa yeni talep sunar', async () => {
    mockRequester({ ticket: myTicket({ status: 'CLOSED' }) })
    open('/portal')
    expect(
      await screen.findByRole('link', { name: /Yeni talep oluştur/ }),
    ).toBeVisible()
  })

  it('yanıt beklenirken yükleniyor durumunu gösterir', async () => {
    mockRequester()
    server.use(
      http.get('*/api/my/tickets', () => new Promise<never>(() => {})),
    )
    open('/portal/tickets')
    await screen.findByRole('heading', { name: 'Taleplerim' })
    expect(screen.getByRole('status')).toHaveTextContent('Yükleniyor')
  })

  it('boş durumu gösterir', async () => {
    mockRequester()
    server.use(http.get('*/api/my/tickets', () => paginated([])))
    open('/portal')
    expect(await screen.findByText('Henüz talebiniz yok')).toBeVisible()
  })

  it('liste hatasında tekrar deneme sunar; 403 oturumu kapatmaz', async () => {
    mockRequester()
    server.use(
      http.get('*/api/my/tickets', () => apiError(403, 'FORBIDDEN')),
    )
    open('/portal/tickets')

    expect(await screen.findByRole('alert')).toHaveTextContent('mesaj FORBIDDEN')
    expect(sessionStore.peek('customer')).not.toBeNull()
  })

  it('401 oturumu kapatır', async () => {
    mockRequester()
    server.use(
      http.get('*/api/my/tickets', () => apiError(401, 'UNAUTHORIZED')),
    )
    open('/portal/tickets')
    await waitFor(() => expect(sessionStore.peek('customer')).toBeNull())
  })

  it('listeyi sayfalar', async () => {
    mockRequester()
    const pages: (string | null)[] = []
    server.use(
      http.get('*/api/my/tickets', ({ request }) => {
        const page = new URL(request.url).searchParams.get('page')
        pages.push(page)
        return paginated([myTicket({ subject: `Sayfa ${page}` })], {
          page: Number(page),
          totalPages: 2,
        })
      }),
    )
    open('/portal/tickets')
    await screen.findByText('Sayfa 1')
    await userEvent.click(screen.getByRole('button', { name: 'Sonraki' }))
    expect(await screen.findByText('Sayfa 2')).toBeVisible()
    expect(pages).toEqual(['1', '2'])
  })

  it('ayrıntıyı ve mesajları gösterir, mesaj gönderir', async () => {
    const state = mockRequester({
      messages: [
        myMessage(),
        myMessage({ id: 'm2', senderType: 'EMPLOYEE', content: 'Bakıyoruz.' }),
      ],
    })
    const bodies = mockSend(() => {
      state.messages = [...state.messages, myMessage({ id: 'm3', content: 'Peki' })]
      return created()
    })
    open('/portal/tickets/t1')

    expect(await screen.findByText('Bakıyoruz.')).toBeVisible()
    // Çalışan adı gösterilmez (iş kuralı 6.1).
    expect(screen.getByText('Acme Agent')).toBeVisible()
    await userEvent.type(await reply(), 'Peki')
    await userEvent.dblClick(send())
    expect(await screen.findByText('Mesaj gönderildi.')).toBeVisible()
    expect(await screen.findAllByText('Siz')).toHaveLength(2)
    expect(bodies).toEqual([{ content: 'Peki' }])
  })

  it('RESOLVED talebe yanıt sonrası durum Açık olur', async () => {
    const state = mockRequester({ ticket: myTicket({ status: 'RESOLVED' }) })
    mockSend(() => {
      state.ticket = myTicket({ status: 'OPEN' })
      return created()
    })
    open('/portal/tickets/t1')

    expect(await screen.findByText(/yeniden açılır/)).toBeVisible()
    await userEvent.type(await reply(), 'Sorun sürüyor')
    await userEvent.click(send())
    expect(await screen.findByText('Açık')).toBeVisible()
    expect(screen.queryByText(/yeniden açılır/)).toBeNull()
  })

  it('CLOSED talepte mesaj formu yoktur', async () => {
    mockRequester({ ticket: myTicket({ status: 'CLOSED' }) })
    open('/portal/tickets/t1')
    expect(await screen.findByText(/yeni mesaj gönderilemez/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Gönder' })).toBeNull()
  })

  it('gönderirken kapanan talepte yazılan mesaj korunur', async () => {
    const state = mockRequester()
    mockSend(() => {
      state.ticket = myTicket({ status: 'CLOSED' })
      return apiError(409, 'TICKET_CLOSED')
    })
    open('/portal/tickets/t1')

    await userEvent.type(await reply(), 'Kaybolmasın')
    await userEvent.click(send())
    expect(
      await screen.findByLabelText('Gönderilemeyen mesajınız'),
    ).toHaveValue('Kaybolmasın')
    expect(screen.getByRole('alert')).toHaveTextContent('mesaj TICKET_CLOSED')
  })

  it('engelli adres hatasında taslak korunur, tekrar gönderilmez', async () => {
    mockRequester()
    const bodies = mockSend(() => apiError(403, 'CUSTOMER_BLOCKED'))
    open('/portal/tickets/t1')

    await userEvent.type(await reply(), 'Merhaba')
    await userEvent.click(send())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj CUSTOMER_BLOCKED',
    )
    expect(await reply()).toHaveValue('Merhaba')
    expect(bodies).toHaveLength(1)
  })

  it('dosyayı multipart yükler ve eki indirir', async () => {
    mockRequester({
      messages: [
        myMessage({
          attachments: [
            {
              id: 'a1',
              fileName: 'fatura.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 100,
            },
          ],
        }),
      ],
    })
    let downloaded: string | undefined
    server.use(
      http.get('*/api/my/tickets/t1/attachments/a1', ({ request }) => {
        downloaded = request.headers.get('Authorization') ?? undefined
        return new HttpResponse('veri')
      }),
    )
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    // jsdom Blob'u node fetch'ten geçemediği için gönderim burada yakalanır.
    const original = globalThis.fetch
    let body: FormData | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (!(init?.body instanceof FormData)) return original(input, init)
      body = init.body
      return Promise.resolve(Response.json({}, { status: 201 }))
    })
    open('/portal/tickets/t1')

    await userEvent.click(
      await screen.findByRole('button', { name: /fatura\.pdf/ }),
    )
    await waitFor(() => expect(downloaded).toMatch(/^Bearer /))

    await userEvent.type(await reply(), 'Ektedir')
    await userEvent.upload(
      screen.getByLabelText('Dosyalar (isteğe bağlı)'),
      new File(['x'], 'not.txt'),
    )
    await userEvent.click(send())
    await screen.findByText('Mesaj gönderildi.')
    expect(body?.get('content')).toBe('Ektedir')
    expect((body?.get('files') as File).name).toBe('not.txt')
  })

  it('erişilemeyen talep bulunamadı olarak görünür', async () => {
    mockRequester()
    server.use(
      http.get('*/api/my/tickets/:id', () =>
        apiError(404, 'RESOURCE_NOT_FOUND'),
      ),
    )
    open('/portal/tickets/baska')
    expect(await screen.findByText('Talep bulunamadı')).toBeVisible()
  })
})

describe('yeni talep sonrası', () => {
  it('portal listesi cache\'ten eski halini göstermez', async () => {
    const state = mockRequester({
      ticket: myTicket({ subject: 'Eski talep', status: 'CLOSED' }),
    })
    server.use(
      http.post('*/api/tickets', () => {
        state.ticket = myTicket({ subject: 'Yeni açılan talep' })
        return HttpResponse.json(state.ticket, { status: 201 })
      }),
    )
    open('/portal')
    await screen.findByText('Eski talep')

    await userEvent.click(
      screen.getByRole('link', { name: /Yeni talep oluştur/ }),
    )
    await userEvent.click(
      await screen.findByRole('combobox', { name: 'Kategori' }),
    )
    await userEvent.click(screen.getByRole('option', { name: 'Fatura' }))
    await userEvent.type(screen.getByLabelText('Konu'), 'Konu')
    await userEvent.type(screen.getByLabelText('Mesaj'), 'Mesaj')
    await userEvent.click(
      screen.getByRole('button', { name: 'Talep oluştur' }),
    )
    await userEvent.click(
      await screen.findByRole('link', { name: 'Taleplerime git' }),
    )

    await userEvent.click(screen.getByRole('link', { name: 'Deskly' }))
    expect(await screen.findByText('Yeni açılan talep')).toBeVisible()
    expect(screen.queryByText('Eski talep')).toBeNull()
  })
})

describe('misafir', () => {
  it('yalnızca /me talebini açar ve mesaj gönderir', async () => {
    mockRequester()
    const requested: string[] = []
    server.use(
      http.get('*/api/my/tickets/:id', ({ params }) => {
        requested.push(String(params.id))
        return HttpResponse.json(myTicket())
      }),
    )
    const bodies = mockSend(created)
    const router = open('/guest', 'guest')

    await userEvent.type(await reply(), 'Merhaba')
    await userEvent.click(send())
    await screen.findByText('Mesaj gönderildi.')
    expect(router.state.location.pathname).toBe('/guest/ticket')
    expect(new Set(requested)).toEqual(new Set(['t1']))
    expect(bodies).toEqual([{ content: 'Merhaba' }])
  })

  const CLOSED_TEXT = 'Bu destek talebi kapatıldığı için artık erişilemiyor.'
  const ENDED_TEXT = 'Bu destek talebine erişiminiz sona erdi.'
  const link = () =>
    screen.queryByRole('link', { name: /yeni erişim bağlantısı/ })

  const unsent = () => screen.queryByLabelText('Gönderilemeyen mesajınız')

  // 401: gerçek backend yanıtı; 409: kapanma ile gönderim aynı ana denk gelirse.
  it.each([401, 409])('kapalı talep (%i): taslağı korur', async (status) => {
    mockRequester()
    mockSend(() => apiError(status, 'TICKET_CLOSED'))
    const router = open('/guest', 'guest')

    await userEvent.type(await reply(), 'Merhaba')
    await userEvent.click(send())

    expect(await screen.findByText(CLOSED_TEXT)).toBeVisible()
    expect(screen.getByText('Kapatılan talebe mesaj gönderemezsiniz.')).toBeVisible()
    expect(unsent()).toHaveValue('Merhaba')
    expect(unsent()).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: 'Gönder' })).toBeNull()
    expect(screen.queryByText('Faturam yanlış görünüyor.')).toBeNull()
    expect(sessionStore.peek('guest')).toBeNull()
    expect(router.state.location.pathname).toBe('/guest/ticket')
    expect(link()).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Destek portalına dön' }),
    ).toBeVisible()
  })

  it('gönderilmeden kapanan talepte de taslak kalır', async () => {
    mockRequester()
    open('/guest', 'guest')
    await userEvent.type(await reply(), 'Yarım kalan')
    server.use(
      http.get('*/api/my/tickets/:id', () => apiError(401, 'TICKET_CLOSED')),
    )

    await act(() => sessionClients.guest.get('/my/tickets/t1').catch(() => {}))

    expect(await screen.findByText(CLOSED_TEXT)).toBeVisible()
    expect(unsent()).toHaveValue('Yarım kalan')
  })

  it('gönderilen mesaj taslak olarak kalmaz; yeni oturum taslağı siler', async () => {
    mockRequester()
    mockSend(created)
    open('/guest', 'guest')

    await userEvent.type(await reply(), 'Gitti')
    expect(sessionStore.guestDraft()).toBe('Gitti')
    await userEvent.click(send())
    await screen.findByText('Mesaj gönderildi.')
    expect(sessionStore.guestDraft()).toBe('')

    sessionStore.keepGuestDraft('eski')
    act(() => void signIn('guest', makeToken('guest', { sub: 't2' })))
    expect(sessionStore.guestDraft()).toBe('')
  })

  it('genel 401 için kapalı olduğunu iddia etmez', async () => {
    mockRequester()
    server.use(
      http.get('*/api/my/tickets/:id', () => apiError(401, 'UNAUTHORIZED')),
    )
    const router = open('/guest', 'guest')

    expect(await screen.findByText(ENDED_TEXT)).toBeVisible()
    expect(screen.queryByText(CLOSED_TEXT)).toBeNull()
    expect(router.state.location.pathname).toBe('/guest/ticket')
    expect(link()).toBeVisible()
  })

  it.each(['TOKEN_EXPIRED', 'INVALID_TOKEN'])(
    '%s mevcut yönlendirmeyi korur',
    async (code) => {
      mockRequester()
      signIn('guest')
      mockMe(() => apiError(401, code))
      const router = renderApp('/guest/ticket')

      await waitFor(() =>
        expect(router.state.location.pathname).toMatch(/\/access$/),
      )
      expect(screen.queryByText(ENDED_TEXT)).toBeNull()
    },
  )

  it('yeni erişim oturumu eski sonlanma bilgisini siler', () => {
    sessionStore.clearIfCurrent('guest', signIn('guest'), 'closed')
    expect(sessionStore.guestEndReason()).toBe('closed')
    signIn('guest')
    expect(sessionStore.guestEndReason()).toBeNull()
  })

  it('müşteri 401 aldığında misafir bildirimi oluşmaz', async () => {
    mockRequester()
    signIn('customer')
    mockMe(() => apiError(401, 'UNAUTHORIZED'))
    renderApp('/portal')

    await waitFor(() => expect(sessionStore.peek('customer')).toBeNull())
    expect(sessionStore.guestEndReason()).toBeNull()
  })

  it('müşteri sayfalarına erişemez', async () => {
    mockRequester()
    // Müşteri şirketi bilinmediğinden giriş açıklaması gösterilir.
    open('/portal/tickets/baska', 'guest')
    expect(await screen.findByText('Oturum açmanız gerekiyor')).toBeVisible()
    expect(screen.queryByText('Faturam yanlış görünüyor.')).toBeNull()
  })
})

describe('cache izolasyonu', () => {
  it('hesap değişince önceki müşterinin verisi gösterilmez', async () => {
    const state = mockRequester({
      ticket: myTicket({ subject: 'Birinci hesabın talebi' }),
    })
    open('/portal/tickets')
    await screen.findByText('Birinci hesabın talebi')

    state.ticket = myTicket({ subject: 'İkinci hesabın talebi' })
    mockMe(() =>
      Response.json({ ...principals.customer(), customerId: 'm2' }),
    )
    act(() =>
      sessionStore.set('customer', makeToken('customer', { sub: 'm2' })),
    )

    expect(screen.queryByText('Birinci hesabın talebi')).toBeNull()
    expect(await screen.findByText('İkinci hesabın talebi')).toBeVisible()
  })
})
