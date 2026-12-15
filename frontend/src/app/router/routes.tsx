import { Navigate, type RouteObject } from 'react-router'

import { CentralLoginRedirect } from '@/app/router/central-login-redirect'

import { GuestLayout } from '@/app/layouts/guest-layout'
import { PortalLayout } from '@/app/layouts/portal-layout'
import { PublicLayout } from '@/app/layouts/public-layout'
import { NotFoundPage } from '@/app/router/not-found-page'
import { RouteError } from '@/app/router/route-error'
import { LoadingState } from '@/components/shared/loading-state'
import {
  GuestTicketLinkPage,
  StaffTicketLinkPage,
  TicketLinkPage,
} from '@/features/auth/pages/ticket-link-page'
import type { LinkKind } from '@/features/auth/api'
import {
  RequireSession,
  RequireStaffRole,
} from '@/features/auth/require-session'
import { CompanyHomePage } from '@/features/company/pages/company-home-page'

// Form kütüphanelerini kullanan sayfalar ana paketi büyütmesin diye ayrı yüklenir.
const requestLinkPage = (path: string, kind: LinkKind): RouteObject => ({
  path,
  lazy: async () => {
    const { RequestLinkPage } =
      await import('@/features/auth/pages/request-link-page')
    return { element: <RequestLinkPage kind={kind} /> }
  },
})

const accountLinkPage = (
  path: string,
  kind: 'setup' | 'reset',
): RouteObject => ({
  path,
  lazy: async () => {
    const { AccountLinkPage } =
      await import('@/features/account/account-link-page')
    return { element: <AccountLinkPage key={kind} kind={kind} /> }
  },
})

const setPasswordPage = (
  path: string,
  kind: 'setup' | 'reset',
): RouteObject => ({
  path,
  lazy: async () => {
    const { SetPasswordPage } =
      await import('@/features/account/set-password-page')
    return { element: <SetPasswordPage key={kind} kind={kind} /> }
  },
})

/** Yalnızca geliştirmede; production paketine girmez. */
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: '/dev/design-system',
        HydrateFallback: LoadingState,
        lazy: async () => {
          const { DesignSystemPage } =
            await import('@/app/dev/design-system-page')
          return { Component: DesignSystemPage }
        },
      },
    ]
  : []

export const routes: RouteObject[] = [
  {
    errorElement: <RouteError />,
    // Ayrı yüklenen sayfa doğrudan açıldığında gösterilir.
    HydrateFallback: LoadingState,
    children: [
      {
        path: '/',
        lazy: async () => {
          const { HomePage } = await import('@/features/marketing/home-page')
          return { Component: HomePage }
        },
      },
      {
        element: <PublicLayout />,
        children: [
          {
            path: '/register',
            lazy: async () => {
              const { RegisterPage } =
                await import('@/features/company/pages/register-page')
              return { Component: RegisterPage }
            },
          },
          {
            path: '/login',
            lazy: async () => {
              const { AccountLoginPage } =
                await import('@/features/account/account-login-page')
              return { Component: AccountLoginPage }
            },
          },
          {
            path: '/auth/verify',
            lazy: async () => {
              const { VerifyLoginPage } =
                await import('@/features/auth/pages/verify-login-page')
              return { Component: VerifyLoginPage }
            },
          },
          {
            path: '/ticket-access',
            lazy: async () => {
              const { TicketAccessPage } =
                await import('@/features/auth/pages/ticket-access-page')
              return { Component: TicketAccessPage }
            },
          },
          {
            path: '/tickets/new',
            lazy: async () => {
              const { NewTicketPage } =
                await import('@/features/tickets/pages/new-ticket-page')
              return { Component: NewTicketPage }
            },
          },
          {
            path: '/email-change',
            lazy: async () => {
              const { EmailChangePage } =
                await import('@/features/auth/pages/email-change-page')
              return { Component: EmailChangePage }
            },
          },
          accountLinkPage('/account/register', 'setup'),
          accountLinkPage('/account/forgot-password', 'reset'),
          setPasswordPage('/account/setup', 'setup'),
          setPasswordPage('/account/reset-password', 'reset'),
          {
            path: '/account/email-change',
            lazy: async () => {
              const { AccountEmailChangePage } =
                await import('@/features/account/email-change-page')
              return { Component: AccountEmailChangePage }
            },
          },
          { path: '/account/login', element: <CentralLoginRedirect /> },
          { path: '/c/:companyId', element: <CompanyHomePage /> },
          {
            path: '/c/:companyId/login',
            element: <CentralLoginRedirect as="customer" />,
          },
          {
            path: '/c/:companyId/staff-login',
            element: <CentralLoginRedirect as="staff" />,
          },
          // Hesabı olmayanlar için geçiş süresince e-posta bağlantısıyla giriş.
          requestLinkPage('/c/:companyId/login/link', 'customer'),
          requestLinkPage('/c/:companyId/staff-login/link', 'staff'),
          requestLinkPage('/c/:companyId/new-ticket', 'verify'),
          requestLinkPage('/c/:companyId/access', 'access'),
          {
            path: '/c/:companyId/tickets/:ticketId',
            element: <TicketLinkPage />,
          },
          {
            path: '/c/:companyId/staff/tickets/:ticketId',
            element: <StaffTicketLinkPage />,
          },
          {
            path: '/c/:companyId/guest/tickets/:ticketId',
            element: <GuestTicketLinkPage />,
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        path: '/account',
        element: (
          <RequireSession type="account">
            <PublicLayout />
          </RequireSession>
        ),
        children: [
          {
            index: true,
            lazy: async () => {
              const { AccountHomePage } =
                await import('@/features/account/account-home-page')
              return { Component: AccountHomePage }
            },
          },
        ],
      },
      {
        path: '/select',
        element: (
          <RequireSession type="account">
            <PublicLayout />
          </RequireSession>
        ),
        children: [
          {
            index: true,
            lazy: async () => {
              const { SelectCompanyPage } =
                await import('@/features/account/select-company-page')
              return { Component: SelectCompanyPage }
            },
          },
        ],
      },
      {
        path: '/app',
        // Personel menüsü public ziyaretçinin paketine girmez.
        lazy: async () => {
          const { StaffLayout } = await import('@/app/layouts/staff-layout')
          return {
            element: (
              <RequireSession type="staff">
                <StaffLayout />
              </RequireSession>
            ),
          }
        },
        children: [
          {
            index: true,
            lazy: async () => {
              const { StaffDashboardPage } =
                await import('@/features/tickets/staff/pages/dashboard-page')
              return { Component: StaffDashboardPage }
            },
          },
          {
            path: 'tickets',
            lazy: async () => {
              const { StaffTicketsPage } =
                await import('@/features/tickets/staff/pages/tickets-page')
              return { Component: StaffTicketsPage }
            },
          },
          {
            path: 'tickets/:ticketId',
            lazy: async () => {
              const { StaffTicketPage } =
                await import('@/features/tickets/staff/pages/ticket-page')
              return { Component: StaffTicketPage }
            },
          },
          {
            path: 'customers',
            lazy: async () => {
              const { CustomersPage } =
                await import('@/features/customers/customers-page')
              return { Component: CustomersPage }
            },
          },
          {
            path: 'customers/:customerId',
            lazy: async () => {
              const { CustomerPage } =
                await import('@/features/customers/customer-page')
              return { Component: CustomerPage }
            },
          },
          {
            path: 'blocked-emails',
            lazy: async () => {
              const { BlockedEmailsPage } =
                await import('@/features/customers/blocked-emails-page')
              return { Component: BlockedEmailsPage }
            },
          },
          {
            path: 'account',
            lazy: async () => {
              const { StaffAccountPage } =
                await import('@/features/auth/pages/account-page')
              return { Component: StaffAccountPage }
            },
          },
          {
            element: <RequireStaffRole role="FOUNDER" />,
            children: [
              {
                path: 'team',
                lazy: async () => {
                  const { TeamPage } = await import('@/features/team/team-page')
                  return { Component: TeamPage }
                },
              },
              {
                path: 'categories',
                lazy: async () => {
                  const { CategoriesPage } =
                    await import('@/features/categories/categories-page')
                  return { Component: CategoriesPage }
                },
              },
              {
                path: 'settings',
                lazy: async () => {
                  const { SettingsPage } =
                    await import('@/features/company/pages/settings-page')
                  return { Component: SettingsPage }
                },
              },
            ],
          },
          {
            path: '*',
            element: <NotFoundPage to="/app" label="Genel Bakış'a dön" />,
          },
        ],
      },
      {
        path: '/portal',
        element: (
          <RequireSession type="customer">
            <PortalLayout />
          </RequireSession>
        ),
        children: [
          {
            index: true,
            lazy: async () => {
              const { PortalHomePage } =
                await import('@/features/tickets/requester/pages/portal-home-page')
              return { Component: PortalHomePage }
            },
          },
          {
            path: 'tickets',
            lazy: async () => {
              const { PortalTicketsPage } =
                await import('@/features/tickets/requester/pages/portal-tickets-page')
              return { Component: PortalTicketsPage }
            },
          },
          {
            path: 'account',
            lazy: async () => {
              const { CustomerAccountPage } =
                await import('@/features/auth/pages/account-page')
              return { Component: CustomerAccountPage }
            },
          },
          {
            path: 'tickets/new',
            lazy: async () => {
              const { PortalNewTicketPage } =
                await import('@/features/tickets/pages/portal-new-ticket-page')
              return { Component: PortalNewTicketPage }
            },
          },
          {
            path: 'tickets/:ticketId',
            lazy: async () => {
              const { PortalTicketPage } =
                await import('@/features/tickets/requester/pages/portal-ticket-page')
              return { Component: PortalTicketPage }
            },
          },
          {
            path: '*',
            element: (
              <NotFoundPage to="/portal" label="Destek taleplerime dön" />
            ),
          },
        ],
      },
      {
        path: '/guest',
        element: (
          <RequireSession type="guest">
            <GuestLayout />
          </RequireSession>
        ),
        children: [
          { index: true, element: <Navigate to="ticket" replace /> },
          {
            path: 'ticket',
            lazy: async () => {
              const { GuestTicketPage } =
                await import('@/features/tickets/requester/pages/guest-ticket-page')
              return { Component: GuestTicketPage }
            },
          },
        ],
      },
      ...devRoutes,
    ],
  },
]
