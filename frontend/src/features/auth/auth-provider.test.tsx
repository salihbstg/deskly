import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { signIn } from '@/test/session'

import { AuthProvider } from './auth-provider'
import { sessionKey } from './queries'
import { sessionStore } from './session-store'

describe('AuthProvider', () => {
  it('oturum kapanınca yalnızca o türün cache verisini siler', () => {
    signIn('staff')
    const client = new QueryClient()
    client.setQueryData([...sessionKey('staff'), 'x'], 1)
    client.setQueryData([...sessionKey('customer'), 'x'], 2)
    client.setQueryData(['company', 'public'], 3)
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>-</AuthProvider>
      </QueryClientProvider>,
    )

    sessionStore.clear('staff')

    expect(client.getQueryData([...sessionKey('staff'), 'x'])).toBeUndefined()
    expect(client.getQueryData([...sessionKey('customer'), 'x'])).toBe(2)
    expect(client.getQueryData(['company', 'public'])).toBe(3)
  })
})
