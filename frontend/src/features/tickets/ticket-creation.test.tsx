import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { CATEGORY, mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import {
  apiError,
  COMPANY_ID,
  mockMe,
  principals,
  signIn,
} from '@/test/session'

const VERIFICATION = 'dogrulama-token-degeri-1234567890'
const GUEST_PATH = `/tickets/new#companyId=${COMPANY_ID}&token=${VERIFICATION}`

interface Sent {
  headers: Headers
  body: unknown
}

const created = () =>
  HttpResponse.json(
    {
      id: 't1',
      categoryId: CATEGORY.id,
      subject: 'Fatura sorusu',
      status: 'OPEN',
      createdAt: '2026-12-13T10:00:00.000Z',
    },
    { status: 201 },
  )

function mockCreate(respond: () => Response | Promise<Response> = created) {
  const sent: Sent[] = []
  server.use(
    http.post('*/api/tickets', async ({ request }) => {
      sent.push({ headers: request.headers, body: await request.json() })
      return respond()
    }),
  )
  return sent
}

/**
 * Vitest, jsdom File içeriğini Node fetch'e aktaramıyor; dosyalı istek fetch
 * sınırında yakalanır. Gerçek multipart kodlaması client.test.ts'te doğrulanır.
 */
function captureUpload() {
  const sent: Sent[] = []
  const passThrough = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    if (!(init?.body instanceof FormData)) return passThrough(input, init)
    sent.push({ headers: new Headers(init.headers), body: init.body })
    return Promise.resolve(created())
  })
  return sent
}

const user = () => userEvent.setup({ applyAccept: false })
type User = ReturnType<typeof user>

async function fill(actor: User) {
  await actor.click(await screen.findByRole('combobox', { name: 'Kategori' }))
  await actor.click(screen.getByRole('option', { name: CATEGORY.name }))
  await actor.type(screen.getByLabelText('Konu'), '  Fatura sorusu ')
  await actor.type(screen.getByLabelText('Mesaj'), 'Merhaba')
}

const submit = (actor: User) =>
  actor.click(screen.getByRole('button', { name: 'Talep oluştur' }))

const fields = {
  categoryId: CATEGORY.id,
  subject: 'Fatura sorusu',
  message: 'Merhaba',
}

describe('misafir talep oluşturma', () => {
  it('JSON gövdede doğrulama token\'ı gönderir, oturum token\'ı göndermez', async () => {
    mockCompany()
    signIn('staff')
    const sent = mockCreate()
    const router = renderApp(GUEST_PATH)
    const actor = user()

    await fill(actor)
    expect(router.state.location.hash).toBe('')
    expect(sent).toEqual([])
    await submit(actor)

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Talebiniz oluşturuldu.',
    )
    expect(sent).toHaveLength(1)
    expect(sent[0].body).toEqual({
      ...fields,
      verificationToken: VERIFICATION,
    })
    expect(sent[0].headers.has('Authorization')).toBe(false)
  })

  it('dosyalı istekte token başlıkta gider; dosya kaldırılabilir', async () => {
    mockCompany()
    const sent = captureUpload()
    renderApp(GUEST_PATH)
    const actor = user()
    await fill(actor)

    await actor.upload(screen.getByLabelText('Dosyalar (isteğe bağlı)'), [
      new File(['bir'], 'bir.txt', { type: 'text/plain' }),
      new File(['iki'], 'iki.txt', { type: 'text/plain' }),
    ])
    await actor.click(
      screen.getByRole('button', { name: 'iki.txt dosyasını kaldır' }),
    )
    await submit(actor)
    await screen.findByRole('status')

    const form = sent[0].body as FormData
    expect(sent[0].headers.get('X-Verification-Token')).toBe(VERIFICATION)
    expect(sent[0].headers.has('Content-Type')).toBe(false)
    expect(sent[0].headers.has('Authorization')).toBe(false)
    expect(form.has('verificationToken')).toBe(false)
    expect(Object.fromEntries([...form].filter(([k]) => k !== 'files'))).toEqual(
      fields,
    )
    expect(form.getAll('files').map((file) => (file as File).name)).toEqual([
      'bir.txt',
    ])
  })

  it('eksik alan ve izinsiz dosyada istek gitmez', async () => {
    mockCompany()
    const sent = mockCreate()
    renderApp(GUEST_PATH)
    const actor = user()
    await screen.findByRole('combobox', { name: 'Kategori' })
    await actor.upload(
      screen.getByLabelText('Dosyalar (isteğe bağlı)'),
      new File(['x'], 'virus.exe'),
    )
    await submit(actor)

    for (const message of [
      'Kategori seçin.',
      'Konu boş bırakılamaz.',
      'Mesaj boş bırakılamaz.',
      'virus.exe: yalnızca PNG, JPEG, PDF ve TXT eklenebilir.',
    ]) {
      expect(await screen.findByText(message)).toBeInTheDocument()
    }
    expect(sent).toEqual([])
  })

  it('beklerken ikinci kez gönderilmez', async () => {
    mockCompany()
    const sent = mockCreate(async () => {
      await delay(100)
      return created()
    })
    renderApp(GUEST_PATH)
    const actor = user()
    await fill(actor)
    await actor.dblClick(
      screen.getByRole('button', { name: 'Talep oluştur' }),
    )

    await screen.findByRole('status')
    expect(sent).toHaveLength(1)
  })

  it.each([
    [
      401,
      'VERIFICATION_LINK_INVALID',
      'Yeni doğrulama bağlantısı isteyin',
    ],
    [
      409,
      'TICKET_ALREADY_ACTIVE',
      'Açık talebinize erişim bağlantısı isteyin',
    ],
    [403, 'CUSTOMER_LOGIN_REQUIRED', 'Müşteri girişi yapın'],
  ])('%i %s yönlendirme gösterir', async (status, code, label) => {
    mockCompany()
    mockCreate(() => apiError(status, code))
    renderApp(GUEST_PATH)
    const actor = user()
    await fill(actor)
    await submit(actor)

    expect(
      await screen.findByRole('link', { name: label }),
    ).toBeInTheDocument()
    // Geçersiz bağlantıyla tekrar gönderilemez; diğerlerinde form korunur.
    expect(
      screen.queryByRole('button', { name: 'Talep oluştur' }) !== null,
    ).toBe(code !== 'VERIFICATION_LINK_INVALID')
    expect(screen.getByLabelText('Mesaj')).toHaveValue('Merhaba')
  })

  it.each([
    [409, 'ATTACHMENT_LIMIT_EXCEEDED'],
    [400, 'UNSUPPORTED_FILE_TYPE'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [403, 'CUSTOMER_BLOCKED'],
    [429, 'RATE_LIMIT_EXCEEDED'],
  ])('%i %s backend mesajını gösterir', async (status, code) => {
    mockCompany()
    mockCreate(() => apiError(status, code))
    renderApp(GUEST_PATH)
    const actor = user()
    await fill(actor)
    await submit(actor)

    expect(await screen.findByRole('alert')).toHaveTextContent(`mesaj ${code}`)
    expect(screen.getByRole('button', { name: 'Talep oluştur' })).toBeEnabled()
  })

  it('ağ hatasında sonucun belirsiz olduğunu söyler ve tekrar göndermez', async () => {
    mockCompany()
    const sent = mockCreate(() => HttpResponse.error())
    renderApp(GUEST_PATH)
    const actor = user()
    await fill(actor)
    await submit(actor)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'oluşturulmuş olabilir',
    )
    expect(sent).toHaveLength(1)
  })

  it('pasifleşen kategori seçimi sıfırlanır', async () => {
    mockCompany()
    mockCreate(() => apiError(409, 'CATEGORY_INACTIVE'))
    renderApp(GUEST_PATH)
    const actor = user()
    await fill(actor)
    await submit(actor)

    await screen.findByRole('alert')
    await waitFor(() =>
      expect(
        screen.getByRole('combobox', { name: 'Kategori' }),
      ).toHaveTextContent('Seçiniz'),
    )
  })

  it.each(['RESTRICTED', 'SITE_ACCOUNT'] as const)(
    '%s şirkette form açılmaz',
    async (mode) => {
      mockCompany(mode)
      renderApp(GUEST_PATH)

      // LoadingState de role="status" kullandığı için metinle beklenir.
      expect(await screen.findByText(/Bu şirkette/)).toBeInTheDocument()
      expect(screen.queryByLabelText('Konu')).not.toBeInTheDocument()
    },
  )

  it('kategori yoksa bunu söyler', async () => {
    mockCompany('OPEN', [])
    renderApp(GUEST_PATH)

    expect(await screen.findByText(/kategori yok/)).toBeInTheDocument()
  })

  it.each(['/tickets/new', '/tickets/new#companyId=c1&token=kisa'])(
    '%s eksik bağlantıdır',
    async (path) => {
      renderApp(path)
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Bağlantı eksik veya hatalı',
      )
    },
  )
})

describe('müşteri talep oluşturma', () => {
  it('müşteri token\'ı ile gönderir, doğrulama token\'ı kullanmaz', async () => {
    mockCompany('RESTRICTED')
    const token = signIn('customer')
    mockMe(() => Response.json(principals.customer()))
    const sent = mockCreate()
    renderApp('/portal/tickets/new')
    const actor = user()
    await fill(actor)
    await submit(actor)

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Talebiniz oluşturuldu.',
    )
    expect(sent[0].headers.get('Authorization')).toBe(`Bearer ${token}`)
    expect(sent[0].headers.has('X-Verification-Token')).toBe(false)
    expect(sent[0].body).toEqual(fields)
  })

  it('dosyalı istek multipart gider, doğrulama başlığı taşımaz', async () => {
    mockCompany('RESTRICTED')
    const token = signIn('customer')
    mockMe(() => Response.json(principals.customer()))
    const sent = captureUpload()
    renderApp('/portal/tickets/new')
    const actor = user()
    await fill(actor)
    await actor.upload(
      screen.getByLabelText('Dosyalar (isteğe bağlı)'),
      new File(['%PDF-'], 'fatura.pdf', { type: 'application/pdf' }),
    )
    await submit(actor)
    await screen.findByText('Talebiniz oluşturuldu.')

    expect(sent[0].headers.get('Authorization')).toBe(`Bearer ${token}`)
    expect(sent[0].headers.has('X-Verification-Token')).toBe(false)
    expect((sent[0].body as FormData).getAll('files')).toHaveLength(1)
  })
})
