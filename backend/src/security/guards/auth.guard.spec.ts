import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Not } from 'typeorm';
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
  const tickets = { existsBy: vi.fn() };
  const guard = new AuthGuard(
    new Reflector(),
    jwt as never,
    users as never,
    customers as never,
    companies as never,
    tickets as never,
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

  it('misafir sorgusu CLOSED ticketı dışlar; bulunamazsa 401', async () => {
    jwt.verifyAsync.mockResolvedValue({
      sub: 't',
      companyId: 'c',
      type: 'guest',
      ticketId: 't',
    });
    companies.existsBy.mockResolvedValue(true);
    tickets.existsBy.mockResolvedValue(false);
    await expect(run('requester', 'Bearer x')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(tickets.existsBy).toHaveBeenCalledWith({
      id: 't',
      companyId: 'c',
      accessVersion: 0,
      status: Not(TicketStatus.CLOSED),
    });
    tickets.existsBy.mockResolvedValue(true);
    await expect(run('requester', 'Bearer x')).resolves.toBe(true);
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
