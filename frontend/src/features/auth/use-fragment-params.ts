import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

/**
 * E-posta bağlantısındaki "#..." parametrelerini belleğe alır ve adres
 * çubuğundan siler (history.replaceState). İlk değer render içinde yalnızca
 * okunur; StrictMode'un çift çalıştırması değeri kaybettirmez.
 */
export function useFragmentParams() {
  const { hash, pathname, search } = useLocation()
  const navigate = useNavigate()
  const [captured, setCaptured] = useState(hash)

  // Sayfa açıkken yeni bir bağlantı gelirse o kullanılır.
  if (hash && hash !== captured) setCaptured(hash)

  useEffect(() => {
    if (hash) void navigate({ pathname, search }, { replace: true })
  }, [hash, pathname, search, navigate])

  return new URLSearchParams(captured.slice(1))
}
