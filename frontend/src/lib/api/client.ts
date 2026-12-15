import { ApiError, apiErrorFromResponse } from './api-error'

export type QueryParams = Record<
  string,
  string | number | boolean | null | undefined
>

export interface RequestOptions {
  query?: QueryParams
  signal?: AbortSignal
  headers?: Record<string, string>
  /** Ayrı origin'de çerez gönderilip alınacaksa 'include'. */
  credentials?: RequestCredentials
}

export interface ApiClientOptions {
  baseUrl: string
  /** Oturum katmanı bağlayacak; istemci token saklamaz. */
  getToken?: () => string | null | Promise<string | null>
  /**
   * Süresi dolan token yerine yenisi; null ise istek tekrarlanmaz. Verilmezse
   * 401 TOKEN_EXPIRED diğer 401'ler gibidir.
   */
  renewToken?: (expired: string) => Promise<string | null>
  /** Token gönderilen istek 401 alırsa, kullanılan token ile çağrılır. */
  onUnauthorized?: (token: string, code: string) => void
}

export interface DownloadedFile {
  blob: Blob
  fileName: string | null
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'

/**
 * Fetch tabanlı, React'ten bağımsız istemci. Yalnızca süresi dolan token
 * yenilendiğinde isteği bir kez tekrarlar; sunucu o isteği işlememiştir. Hata
 * olarak ApiError veya (iptalde) AbortError fırlatır.
 */
export function createApiClient({
  baseUrl,
  getToken,
  renewToken,
  onUnauthorized,
}: ApiClientOptions) {
  function buildUrl(path: string, query: QueryParams = {}) {
    // Token'ın başka sunucuya veya beklenmeyen bir yola gitmesini engeller.
    if (!path.startsWith('/') || path.startsWith('//') || /\/\.\.?(\/|$)/.test(path)) {
      throw new Error(`Geçersiz API yolu: ${path}`)
    }
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params.append(key, String(value))
      }
    }
    const search = params.toString()
    return `${baseUrl}${path}${search ? `?${search}` : ''}`
  }

  /** İptal olduğu gibi yükselir; diğer aktarım hataları NETWORK_ERROR olur. */
  async function transport<T>(run: () => Promise<T>, signal?: AbortSignal) {
    try {
      return await run()
    } catch (cause) {
      if (signal?.aborted) throw cause
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message:
          'Sunucuya ulaşılamıyor. Bağlantınızı kontrol edip tekrar deneyin.',
        cause,
      })
    }
  }

  async function send(
    method: Method,
    path: string,
    body: unknown,
    options: RequestOptions,
    renewed?: string,
  ): Promise<Response> {
    const { query, signal, headers: extra, credentials } = options
    const url = buildUrl(path, query)
    const headers = new Headers(extra)
    const token = renewed ?? (await getToken?.())
    if (token) headers.set('Authorization', `Bearer ${token}`)

    let payload: BodyInit | undefined
    if (body instanceof FormData) {
      // Sınır (boundary) değerini tarayıcı ekler.
      headers.delete('Content-Type')
      payload = body
    } else if (body !== undefined) {
      headers.set('Content-Type', 'application/json')
      payload = JSON.stringify(body)
    }

    const response = await transport(
      () =>
        fetch(url, { method, headers, body: payload, signal, credentials }),
      signal,
    )
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      const error = apiErrorFromResponse(response.status, response.headers, text)
      if (token && !renewed && error.code === 'TOKEN_EXPIRED') {
        const next = await renewToken?.(token)
        if (next) return send(method, path, body, options, next)
      }
      // E-posta bağlantısı hatası oturumla ilgili değildir; 403 oturumu kapatmaz.
      if (
        token &&
        error.status === 401 &&
        error.code !== 'VERIFICATION_LINK_INVALID'
      ) {
        onUnauthorized?.(token, error.code)
      }
      throw error
    }
    return response
  }

  /** Boş gövde (204 vb.) undefined döner. */
  async function json<T>(
    method: Method,
    path: string,
    body: unknown,
    options: RequestOptions = {},
  ): Promise<T> {
    const response = await send(method, path, body, {
      ...options,
      headers: { Accept: 'application/json', ...options.headers },
    })
    const text = await transport(() => response.text(), options.signal)
    if (!text) return undefined as T
    try {
      return JSON.parse(text) as T
    } catch (cause) {
      throw new ApiError({
        status: response.status,
        code: 'INVALID_RESPONSE',
        message: 'Sunucudan beklenmeyen bir yanıt alındı.',
        requestId: response.headers.get('X-Request-Id'),
        cause,
      })
    }
  }

  return {
    get: <T>(path: string, options?: RequestOptions) =>
      json<T>('GET', path, undefined, options),
    post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
      json<T>('POST', path, body, options),
    patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
      json<T>('PATCH', path, body, options),
    delete: <T = void>(path: string, options?: RequestOptions) =>
      json<T>('DELETE', path, undefined, options),

    async download(
      path: string,
      options: RequestOptions = {},
    ): Promise<DownloadedFile> {
      const response = await send('GET', path, undefined, options)
      const blob = await transport(() => response.blob(), options.signal)
      return {
        blob,
        fileName: parseFileName(response.headers.get('Content-Disposition')),
      }
    },
  }
}

export type ApiClient = ReturnType<typeof createApiClient>

/** Backend `filename*=UTF-8''...` ve ASCII yedeği `filename="..."` gönderir. */
function parseFileName(header: string | null): string | null {
  const encoded = header?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  if (encoded) {
    try {
      return decodeURIComponent(encoded)
    } catch {
      // Bozuk kodlamada ASCII adına düşülür.
    }
  }
  return header?.match(/filename="([^"]*)"/i)?.[1] ?? null
}
