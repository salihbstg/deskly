export const DEFAULT_API_BASE_URL = '/api'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * VITE_API_URL'i doğrular. Aynı origin'de bir yol ("/api") veya mutlak bir
 * http(s) adresi kabul edilir. Production'da düz http yalnızca yerel makineye
 * izin verir. Saf fonksiyondur: hem tarayıcı kodu hem vite.config kullanır.
 */
export function resolveApiBaseUrl(
  value: string | undefined,
  { production }: { production: boolean },
): string {
  const text = value?.trim()
  if (!text) return DEFAULT_API_BASE_URL

  const invalid = (reason: string) =>
    new Error(`VITE_API_URL geçersiz: ${reason}`)

  if (text.startsWith('/')) {
    // "//host" ve "/\host" tarayıcıda başka bir sunucuya gider.
    if (text.startsWith('//') || /[?#\\]/.test(text)) {
      throw invalid('yol "/api" biçiminde olmalıdır.')
    }
    return text.replace(/\/+$/, '')
  }

  if (!URL.canParse(text)) {
    throw invalid('"/" ile başlayan bir yol veya tam adres olmalıdır.')
  }
  const url = new URL(text)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw invalid('yalnızca http ve https desteklenir.')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw invalid('kimlik bilgisi, sorgu veya # içeremez.')
  }
  if (production && url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    throw invalid('production adresi https olmalıdır.')
  }
  return url.href.replace(/\/+$/, '')
}
