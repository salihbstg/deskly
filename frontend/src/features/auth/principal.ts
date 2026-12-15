import { createContext, useContext } from 'react'

import type {
  AccountPrincipal,
  CustomerPrincipal,
  GuestPrincipal,
  Principal,
  StaffPrincipal,
} from './types'

/** Guard doğrulanmış kullanıcıyı altındaki sayfalara verir. */
export const PrincipalContext = createContext<Principal | null>(null)

export function useGuestPrincipal(): GuestPrincipal {
  const principal = useContext(PrincipalContext)
  if (principal?.type !== 'GUEST') {
    throw new Error("useGuestPrincipal misafir guard'ı altında kullanılmalıdır.")
  }
  return principal
}

export function useStaffPrincipal(): StaffPrincipal {
  const principal = useContext(PrincipalContext)
  if (principal?.type !== 'STAFF') {
    throw new Error('useStaffPrincipal personel guard\'ı altında kullanılmalıdır.')
  }
  return principal
}

export function useCustomerPrincipal(): CustomerPrincipal {
  const principal = useContext(PrincipalContext)
  if (principal?.type !== 'CUSTOMER') {
    throw new Error(
      "useCustomerPrincipal müşteri guard'ı altında kullanılmalıdır.",
    )
  }
  return principal
}

export function useAccountPrincipal(): AccountPrincipal {
  const principal = useContext(PrincipalContext)
  if (principal?.type !== 'ACCOUNT') {
    throw new Error(
      "useAccountPrincipal hesap guard'ı altında kullanılmalıdır.",
    )
  }
  return principal
}
