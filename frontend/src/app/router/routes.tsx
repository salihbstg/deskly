import { Navigate, type RouteObject } from 'react-router'

import { GuestLayout } from '@/app/layouts/guest-layout'
import { PortalLayout } from '@/app/layouts/portal-layout'
import { PublicLayout } from '@/app/layouts/public-layout'
import { StaffLayout } from '@/app/layouts/staff-layout'
import { NotFoundPage } from '@/app/router/not-found-page'
import { PlaceholderPage } from '@/app/router/placeholder-page'
import { RouteError } from '@/app/router/route-error'
import { LoadingState } from '@/components/shared/loading-state'
import { TicketLinkPage } from '@/features/auth/pages/ticket-link-page'
import type { LinkKind } from '@/features/auth/api'
import {
  RequireSession,
  RequireStaffRole,
} from '@/features/auth/require-session'
import { CompanyHomePage } from '@/features/company/pages/company-home-page'

const page = (path: string, title: string): RouteObject => ({
  path,
  element: <PlaceholderPage title={title} />,
})

// Form kütüphanelerini kullanan sayfalar ana paketi büyütmesin diye ayrı yüklenir.
const requestLinkPage = (path: string, kind: LinkKind): RouteObject => ({
  path,
  lazy: async () => {
    const { RequestLinkPage } =
      await import('@/features/auth/pages/request-link-page')
    return { element: <RequestLinkPage kind={kind} /> }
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
        element: <PublicLayout />,
        children: [
          page('/', 'Deskly'),
          page('/register', 'Şirket kaydı'),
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
          { path: '/c/:companyId', element: <CompanyHomePage /> },
          requestLinkPage('/c/:companyId/login', 'customer'),
          requestLinkPage('/c/:companyId/staff-login', 'staff'),
          requestLinkPage('/c/:companyId/new-ticket', 'verify'),
          requestLinkPage('/c/:companyId/access', 'access'),
          {
            path: '/c/:companyId/tickets/:ticketId',
            element: <TicketLinkPage />,
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        path: '/app',
        element: (
          <RequireSession type="staff">
            <StaffLayout />
          </RequireSession>
        ),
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
          page('customers', 'Müşteriler'),
          page('customers/:customerId', 'Müşteri ayrıntısı'),
          page('blocked-emails', 'Engellenen adresler'),
          page('categories', 'Kategoriler'),
          {
            element: <RequireStaffRole role="FOUNDER" />,
            children: [page('team', 'Ekip'), page('settings', 'Ayarlar')],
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
