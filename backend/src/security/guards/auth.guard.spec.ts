import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TicketStatus } from '../../ticket/enums/ticket-status.enum.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { Public, Requesters, Roles } from '../decorators/auth.decorators.js';
import { AuthGuard } from './auth.guard.js';

class Routes {
  @Public() open() {}
  @Roles(UserRole.FOUNDER) founder() {}
  @Requesters() requester() {}
  undecorated() {}
}

describe('AuthGuard', () => {
  const jwt = { verifyAsync: vi.fn() };
  const users = { findOneBy: vi.fn() };
  const customers = { findOneBy: vi.fn() };
  const companies = { existsBy: vi.fn() };
  const tickets = { findOne: vi.fn() };
  const sessions = { existsBy: vi.fn() };
  const guard = new AuthGuard(
    new Reflector(),
    jwt as never,
    users as never,
    customers as never,
    companies as never,
    tickets as never,
    sessions as never,
  );

  const run = (handler: keyof Routes, authorization?: string) =>
    guard.canActivate({
      getHandler: () => Routes.prototype[handler],
      getClass: () => Routes,
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization } }),
      }),
    } as never);

  const signedIn = (role: UserRole) => {
    jwt.verifyAsync.mockResolvedValue({
      sub: 'u',
      companyId: 'c',
      type: 'staff',
    });
    companies.existsBy.mockResolvedValue(true);
    users.findOneBy.mockResolvedValue({ id: 'u', companyId: 'c', role });
  };

  beforeEach(() => vi.resetAllMocks());

  it('public route token istemez', async () => {
    await expect(run('open')).resolves.toBe(true);
  });

  it('header yoksa veya imza geçersizse 401', async () => {
    await expect(run('founder')).rejects.toThrow(UnauthorizedException);
    jwt.verifyAsync.mockRejectedValue(new Error());
    await expect(run('founder', 'Bearer x')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rol veritabanından okunur', async () => {
    signedIn(UserRole.FOUNDER);
    await expect(run('founder', 'Bearer x')).resolves.toBe(true);
    signedIn(UserRole.EMPLOYEE);
    await expect(run('founder', 'Bearer x')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('dekoratörsüz route varsayılan olarak reddedilir', async () => {
    signedIn(UserRole.FOUNDER);
    await expect(run('undecorated', 'Bearer x')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('misafir: açık talep geçer, CLOSED ayrı kodla reddedilir', async () => {
    jwt.verifyAsync.mockResolvedValue({
      sub: 't',
      companyId: 'c',
      type: 'guest',
      ticketId: 't',
    });
    companies.existsBy.mockResolvedValue(true);
    const attempt = () => run('requester', 'Bearer x');

    tickets.findOne.mockResolvedValue(null);
    await expect(attempt()).rejects.toMatchObject({
      status: 401,
      errorCode: undefined,
    });
    expect(tickets.findOne).toHaveBeenCalledWith({
      select: { id: true, status: true },
      where: { id: 't', companyId: 'c', accessVersion: 0 },
    });

    tickets.findOne.mockResolvedValue({ id: 't', status: TicketStatus.CLOSED });
    await expect(attempt()).rejects.toMatchObject({
      status: 401,
      errorCode: 'TICKET_CLOSED',
    });

    tickets.findOne.mockResolvedValue({ id: 't', status: TicketStatus.OPEN });
    await expect(attempt()).resolves.toBe(true);
  });

  it('sid taşıyan token iptal edilmiş oturumla geçmez', async () => {
    signedIn(UserRole.FOUNDER);
    jwt.verifyAsync.mockResolvedValue({
      sub: 'u',
      companyId: 'c',
      type: 'staff',
      sid: 's',
    });
    sessions.existsBy.mockResolvedValue(false);
    await expect(run('founder', 'Bearer x')).rejects.toThrow(
      UnauthorizedException,
    );
    sessions.existsBy.mockResolvedValue(true);
    await expect(run('founder', 'Bearer x')).resolves.toBe(true);
    expect(sessions.existsBy.mock.calls[0][0]).toMatchObject({
      id: 's',
      companyId: 'c',
      userId: 'u',
      subjectType: 'STAFF',
    });
  });

  it('kullanıcı sorgusu JWT şirketiyle sınırlıdır', async () => {
    signedIn(UserRole.FOUNDER);
    await run('founder', 'Bearer x');
    expect(users.findOneBy).toHaveBeenCalledWith({
      id: 'u',
      companyId: 'c',
      isActive: true,
    });
  });
});
