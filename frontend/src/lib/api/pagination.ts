import type { ApiClient } from './client'

/** Tüm liste endpoint'lerinin yanıtı. */
export interface Paginated<T> {
  data: T[]
  meta: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

/** Tüm sayfaları toplar (backend limiti en fazla 100). */
export async function getAllPages<T>(
  client: ApiClient,
  path: string,
  signal?: AbortSignal,
) {
  const items: T[] = []
  for (let page = 1, pages = 1; page <= pages; page++) {
    const result = await client.get<Paginated<T>>(path, {
      query: { page, limit: 100 },
      signal,
    })
    items.push(...result.data)
    pages = result.meta.totalPages
  }
  return items
}

/** Backend: page >= 1 (varsayılan 1), limit 1–100 (varsayılan 10). */
export type PaginationQuery = {
  page?: number
  limit?: number
}
