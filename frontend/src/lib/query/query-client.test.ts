// @vitest-environment node
import { MutationObserver, onlineManager } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { createApiClient } from '@/lib/api/client'
import { server } from '@/test/server'

import { createQueryClient } from './query-client'

const BASE = 'http://api.test'
const api = createApiClient({ baseUrl: BASE })

/** İstek sayısını tutar; status 0 ağ hatasıdır. */
function failingEndpoint(method: 'get' | 'post', status: number) {
  const calls = vi.fn()
  server.use(
    http[method](`${BASE}/items`, () => {
      calls()
      return status === 0
        ? HttpResponse.error()
        : new HttpResponse(null, { status })
    }),
  )
  return calls
}

const runQuery = (onError = vi.fn()) =>
  createQueryClient({ onError }).fetchQuery({
    queryKey: ['items'],
    queryFn: ({ signal }) => api.get('/items', { signal }),
    retryDelay: 0,
  })

const runMutation = (onError = vi.fn()) =>
  new MutationObserver(createQueryClient({ onError }), {
    mutationFn: () => api.post('/items', {}),
  }).mutate()

describe('GET tekrar politikası', () => {
  it.each([0, 503])(
    '%i durumunda en fazla iki kez tekrar dener ve hatayı bir kez bildirir',
    async (status) => {
      const calls = failingEndpoint('get', status)
      const onError = vi.fn()

      await expect(runQuery(onError)).rejects.toMatchObject({ status })
      expect(calls).toHaveBeenCalledTimes(3)
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ status }),
        'query',
      )
    },
  )

  it.each([400, 401, 403, 404, 409, 429, 500])(
    '%i durumunda tekrar denemez',
    async (status) => {
      const calls = failingEndpoint('get', status)
      await expect(runQuery()).rejects.toMatchObject({ status })
      expect(calls).toHaveBeenCalledTimes(1)
    },
  )
})

describe('mutation', () => {
  it.each([0, 503, 429])(
    '%i durumunda tekrar gönderilmez',
    async (status) => {
      const calls = failingEndpoint('post', status)
      const onError = vi.fn()

      await expect(runMutation(onError)).rejects.toMatchObject({ status })
      expect(calls).toHaveBeenCalledTimes(1)
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ status }),
        'mutation',
      )
    },
  )

  it('çevrimdışıyken kuyruğa alınmaz, hemen başarısız olur', async () => {
    const calls = failingEndpoint('post', 0)
    onlineManager.setOnline(false)
    try {
      await expect(runMutation()).rejects.toMatchObject({ status: 0 })
      expect(calls).toHaveBeenCalledTimes(1)
    } finally {
      onlineManager.setOnline(true)
    }
  })
})
