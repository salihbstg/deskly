import { HttpException, UnauthorizedException } from '@nestjs/common';
import { RateLimitService } from '../../common/rate-limit.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  const manager = { existsBy: vi.fn(), findOneBy: vi.fn() };
  const dataSource = {
    transaction: vi.fn((work: (m: typeof manager) => unknown) => work(manager)),
  };
  const jwt = { signAsync: vi.fn().mockResolvedValue('jwt') };
  const tokens = { consume: vi.fn() };
  const notifications = { enqueue: vi.fn() };
  const sessions = { create: vi.fn() };
  const service = () =>
    new AuthService(
      dataSource as never,
      jwt as never,
      tokens as never,
      notifications as never,
      new RateLimitService(),
      sessions as never,
    );

  beforeEach(() => vi.clearAllMocks());

  it('yalnızca mevcut aktif hesap için bildirim yazar', async () => {
    manager.existsBy.mockResolvedValue(false);
    await service().enqueueLoginEmail('staff', 'c', 'a@b.com');
    expect(notifications.enqueue).not.toHaveBeenCalled();

    manager.existsBy.mockResolvedValue(true);
    await service().enqueueLoginEmail('staff', 'c', 'a@b.com');
    expect(notifications.enqueue).toHaveBeenCalledWith(manager, {
      companyId: 'c',
      type: 'STAFF_LOGIN',
      recipientEmail: 'a@b.com',
      ticketId: null,
    });
  });

  it('e-posta başına dördüncü isteği reddeder', () => {
    manager.existsBy.mockResolvedValue(false);
    const auth = service();
    for (let i = 0; i < 3; i++) auth.requestLogin('staff', 'c', 'a@b.com');
    expect(() => auth.requestLogin('staff', 'c', 'a@b.com')).toThrow(
      HttpException,
    );
  });

  it('geçersiz token 401', async () => {
    tokens.consume.mockResolvedValue(null);
    await expect(service().createSession('staff', 't')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('geçerli token için şirket bilgili JWT üretir', async () => {
    tokens.consume.mockResolvedValue({ companyId: 'c', email: 'a@b.com' });
    manager.findOneBy.mockResolvedValue({ id: 'u', companyId: 'c' });
    manager.existsBy.mockResolvedValue(true);
    sessions.create.mockResolvedValue({
      sid: 's',
      refreshToken: 'r',
      maxAgeMs: 1,
    });
    await expect(service().createSession('staff', 't')).resolves.toEqual({
      accessToken: 'jwt',
      refreshToken: 'r',
      maxAgeMs: 1,
    });
    expect(jwt.signAsync).toHaveBeenCalledWith({
      sub: 'u',
      companyId: 'c',
      type: 'staff',
      sid: 's',
    });
  });
});
