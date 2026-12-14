/** Klavye kullanıcısı navigasyonu atlayıp içeriğe geçebilsin. */
export function SkipLink() {
  return (
    <a
      href="#content"
      className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
    >
      İçeriğe geç
    </a>
  )
}
