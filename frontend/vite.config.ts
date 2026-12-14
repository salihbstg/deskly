import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

import { resolveApiBaseUrl } from './src/lib/api/base-url.ts'
import { buildCsp } from './src/lib/security/csp.ts'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const root = fileURLToPath(new URL('.', import.meta.url))
  const env = loadEnv(mode, root, ['VITE_', 'API_PROXY_'])

  if (command === 'build') {
    // Hatalı adresle paket üretilmesin.
    resolveApiBaseUrl(env.VITE_API_URL, { production: true })
    if (!env.VITE_API_URL) {
      console.warn(
        'VITE_API_URL tanımlı değil: "/api" kullanılacak. Sunucuda reverse proxy gerekir.',
      )
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      babel({ presets: [reactCompilerPreset()] }),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    // Derlenmiş paketi CSP ile denemek için; ihlaller konsola yazılır.
    preview: {
      headers: {
        'Content-Security-Policy-Report-Only': buildCsp(
          resolveApiBaseUrl(env.VITE_API_URL, { production: false }),
          { reportOnly: true },
        ),
      },
    },
    server: {
      proxy: {
        // Backend'de global prefix yok: "/api" yalnızca burada vardır ve silinir.
        '^/api/': {
          target: env.API_PROXY_TARGET || 'http://localhost:3000',
          changeOrigin: true,
          rewrite: (path: string) => path.replace(/^\/api/, ''),
        },
      },
    },
  }
})
