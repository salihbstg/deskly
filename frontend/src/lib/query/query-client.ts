import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'

import { ApiError } from '@/lib/api/api-error'

const MAX_QUERY_RETRIES = 2

/** Query'ler yalnızca GET içindir; geçici hatalarda sınırlı tekrar edilir. */
export function shouldRetryQuery(failureCount: number, error: Error) {
  return (
    failureCount < MAX_QUERY_RETRIES &&
    error instanceof ApiError &&
    (error.code === 'NETWORK_ERROR' || error.status === 503)
  )
}

const isClientError = (error: Error | null) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500

export type ErrorReporter = (error: Error, source: 'query' | 'mutation') => void

const logError: ErrorReporter = (error, source) => {
  if (!import.meta.env.DEV) return
  // Mesaj, gövde ve URL kişisel veri taşıyabilir; yalnızca teşhis alanları.
  const detail =
    error instanceof ApiError
      ? `status=${error.status} code=${error.code} requestId=${error.requestId ?? '-'}`
      : error.name
  console.warn(`[${source}] ${detail}`)
}

export function createQueryClient({
  onError = logError,
}: { onError?: ErrorReporter } = {}) {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => onError(error, 'query'),
    }),
    mutationCache: new MutationCache({
      onError: (error) => onError(error, 'mutation'),
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: shouldRetryQuery,
        // 4xx aynı istekle düzelmez; odak/bağlantı dönüşünde yinelenmez.
        refetchOnWindowFocus: (query) => !isClientError(query.state.error),
        refetchOnReconnect: (query) => !isClientError(query.state.error),
      },
      mutations: {
        retry: false,
        // Çevrimdışıyken kuyruğa alınıp sonradan kendiliğinden gönderilmez.
        networkMode: 'always',
      },
    },
  })
}
