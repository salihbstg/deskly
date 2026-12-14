/**
 * Production paketinin Content-Security-Policy'si. Geliştirme sunucusuna
 * uygulanmaz: Vite HMR inline script ve WebSocket kullanır. Saf fonksiyondur:
 * vite.config (preview) ve testler kullanır; Nginx'e elle kopyalanır.
 */
export function buildCsp(
  apiBaseUrl: string,
  { reportOnly }: { reportOnly: boolean },
): string {
  // "/api" aynı origin'dir; tam adres ayrıca izinlenmelidir.
  const apiOrigin = /^https?:/.test(apiBaseUrl)
    ? ` ${new URL(apiBaseUrl).origin}`
    : ''
  const directives = [
    "default-src 'self'",
    // Inline ve dış script yok.
    "script-src 'self'",
    // Radix ve kaydırma kilidi çalışma anında <style> ve style="" ekler.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    // Inter paketle birlikte sunulur.
    "font-src 'self'",
    `connect-src 'self'${apiOrigin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ]
  // Tarayıcılar bu yönergeyi Report-Only başlığında yok sayıp uyarı verir.
  if (!reportOnly) directives.push("frame-ancestors 'none'")
  return directives.join('; ')
}
