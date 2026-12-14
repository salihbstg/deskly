// @vitest-environment node
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '@/test/server'

import { ApiError } from './api-error'
import { createApiClient } from './client'

const BASE = 'http://api.test'
const api = createApiClient({ baseUrl: BASE })

const errorResponse = (
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  HttpResponse.json(
    {
      success: false,
      statusCode: status,
      code,
      message: `mesaj ${status}`,
      timestamp: '2026-12-13T10:00:00.000Z',
      path: '/x',
      requestId: 'req-1',
      ...extra,
    },
    { status, headers },
  )

const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

describe('başarılı yanıtlar', () => {
  it('JSON döner; GET gövde başlığı ve token göndermez', async () => {
    let request: Request | undefined
    server.use(
      http.get(`${BASE}/items`, (info) => {
        request = info.request
        return HttpResponse.json({ id: '1' })
      }),
    )

    await expect(
      api.get('/items', {
        query: { page: 2, limit: 10, status: undefined, q: '', a: null },
      }),
    ).resolves.toEqual({ id: '1' })
    expect(new URL(request!.url).search).toBe('?page=2&limit=10')
    expect(request!.headers.get('Accept')).toBe('application/json')
    expect(request!.headers.has('Content-Type')).toBe(false)
    expect(request!.headers.has('Authorization')).toBe(false)
  })

  it('JSON gövde gönderir ve sağlayıcı varsa Bearer ekler', async () => {
    let request: Request | undefined
    server.use(
      http.post(`${BASE}/items`, async (info) => {
        request = info.request.clone()
        return HttpResponse.json(await info.request.json(), { status: 201 })
      }),
    )
    const authed = createApiClient({ baseUrl: BASE, getToken: () => 'tkn' })

    await expect(authed.post('/items', { name: 'a' })).resolves.toEqual({
      name: 'a',
    })
    expect(request!.headers.get('Content-Type')).toBe('application/json')
    expect(request!.headers.get('Authorization')).toBe('Bearer tkn')
  })

  it.each([200, 202, 204])('boş %i yanıtı undefined döner', async (status) => {
    server.use(
      http.delete(`${BASE}/items/1`, () => new HttpResponse(null, { status })),
    )
    await expect(api.delete('/items/1')).resolves.toBeUndefined()
  })

  it('JSON olmayan 200 yanıtı INVALID_RESPONSE olur', async () => {
    server.use(http.get(`${BASE}/items`, () => HttpResponse.html('<html>')))
    const error = await failure(api.get('/items'))
    expect(error).toMatchObject({ status: 200, code: 'INVALID_RESPONSE' })
  })
})

describe('HTTP hataları', () => {
  it('400 doğrulama ayrıntılarını taşır', async () => {
    const details = [{ field: 'founder.email', message: 'Geçersiz.' }]
    server.use(
      http.post(`${BASE}/items`, () =>
        errorResponse(400, 'VALIDATION_ERROR', { details }),
      ),
    )
    const error = await failure(api.post('/items', {}))
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'mesaj 400',
      details,
      requestId: 'req-1',
      retryAfter: null,
    })
  })

  it.each([
    [401, 'TOKEN_EXPIRED'],
    [403, 'FORBIDDEN'],
    [404, 'RESOURCE_NOT_FOUND'],
    [409, 'TICKET_CLOSED'],
    [500, 'INTERNAL_SERVER_ERROR'],
    [503, 'SERVICE_UNAVAILABLE'],
  ])('%i yanıtı %s koduyla ApiError olur', async (status, code) => {
    server.use(http.get(`${BASE}/items`, () => errorResponse(status, code)))
    const error = await failure(api.get('/items'))
    expect(error).toMatchObject({ status, code, details: [] })
  })

  it('429 yanıtında Retry-After saniyesini okur', async () => {
    server.use(
      http.post(`${BASE}/items`, () =>
        errorResponse(429, 'RATE_LIMIT_EXCEEDED', {}, { 'Retry-After': '42' }),
      ),
    )
    const error = await failure(api.post('/items', {}))
    expect(error).toMatchObject({ status: 429, retryAfter: 42 })
  })

  it('tanınmayan kodda duruma göre karar verir', async () => {
    server.use(http.get(`${BASE}/items`, () => errorResponse(409, 'YENI_KOD')))
    const error = await failure(api.get('/items'))
    expect(error.code).toBe('RESOURCE_CONFLICT')
  })

  it('backend biçiminde olmayan gövdeyi kullanıcıya göstermez', async () => {
    server.use(
      http.get(`${BASE}/items`, () =>
        HttpResponse.text('proxy error at 10.0.0.1', {
          status: 500,
          headers: { 'X-Request-Id': 'req-2' },
        }),
      ),
    )
    const error = await failure(api.get('/items'))
    expect(error).toMatchObject({
      status: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Beklenmeyen bir hata oluştu.',
      requestId: 'req-2',
    })
  })

  it('proxy 502 yanıtını hizmet kullanılamıyor olarak bildirir', async () => {
    server.use(
      http.get(`${BASE}/items`, () => new HttpResponse(null, { status: 502 })),
    )
    const error = await failure(api.get('/items'))
    expect(error).toMatchObject({ status: 502, code: 'SERVICE_UNAVAILABLE' })
  })
})

describe('aktarım', () => {
  it('ağ hatası status 0 ve NETWORK_ERROR olur', async () => {
    server.use(http.get(`${BASE}/items`, () => HttpResponse.error()))
    const error = await failure(api.get('/items'))
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' })
  })

  it('iptal edilen istek AbortError olarak yükselir', async () => {
    server.use(
      http.get(`${BASE}/items`, async () => {
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    const controller = new AbortController()
    const request = api.get('/items', { signal: controller.signal })
    controller.abort()

    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('FormData için Content-Type sınırını fetch belirler', async () => {
    let contentType: string | null = null
    let fileName: string | undefined
    server.use(
      http.post(`${BASE}/files`, async ({ request }) => {
        contentType = request.headers.get('Content-Type')
        const file = (await request.formData()).get('files')
        fileName = file instanceof File ? file.name : undefined
        return HttpResponse.json({})
      }),
    )
    const form = new FormData()
    form.append('files', new File(['x'], 'a.txt', { type: 'text/plain' }))

    await api.post('/files', form, {
      headers: { 'Content-Type': 'application/json' },
    })
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/)
    expect(fileName).toBe('a.txt')
  })

  it('dosyayı Blob ve UTF-8 adıyla indirir', async () => {
    server.use(
      http.get(
        `${BASE}/files/1`,
        () =>
          new HttpResponse('içerik', {
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Content-Disposition': `attachment; filename="_zet.txt"; filename*=UTF-8''%C3%B6zet.txt`,
            },
          }),
      ),
    )
    const file = await api.download('/files/1')
    expect(file.fileName).toBe('özet.txt')
    await expect(file.blob.text()).resolves.toBe('içerik')
  })

  it('indirme hatası da ApiError olur', async () => {
    server.use(
      http.get(`${BASE}/files/1`, () =>
        errorResponse(404, 'RESOURCE_NOT_FOUND'),
      ),
    )
    const error = await failure(api.download('/files/1'))
    expect(error.status).toBe(404)
  })

  it.each(['items', '//evil.test/x', '/a/../b'])(
    'güvensiz yolu (%s) reddeder',
    async (path) => {
      await expect(api.get(path)).rejects.toThrow('Geçersiz API yolu')
    },
  )
})
