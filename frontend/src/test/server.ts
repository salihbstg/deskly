import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

/**
 * Handler'ları her test kendisi ekler: server.use(...). Yalnızca oturum
 * altyapısının istekleri varsayılan yanıt alır: sunucuda oturum yok.
 */
export const server = setupServer(
  http.post('*/api/auth/refresh', () =>
    HttpResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 }),
  ),
  http.post('*/api/auth/logout', () => new HttpResponse(null, { status: 204 })),
  http.get('*/api/auth/sessions', () => HttpResponse.json([])),
)
