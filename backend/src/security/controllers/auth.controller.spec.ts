import { AuthController } from './auth.controller.js';

describe('AuthController', () => {
  const service = { requestLogin: vi.fn(), createSession: vi.fn() };
  const cookies = { open: vi.fn() };
  const controller = new AuthController(service as never, cookies as never);
  const dto = { companyId: 'c', email: 'a@b.com' };

  beforeEach(() => vi.clearAllMocks());

  it('giriş isteklerini hesap bilgisi sızdırmayan yanıtla iletir', () => {
    const staff = controller.requestStaffLogin(dto);
    const customer = controller.requestCustomerLogin(dto);
    expect(staff).toEqual(customer);
    expect(service.requestLogin.mock.calls).toEqual([
      ['staff', 'c', 'a@b.com'],
      ['customer', 'c', 'a@b.com'],
    ]);
  });

  it('oturum isteklerini hesap türüyle iletir ve çerez katmanına verir', async () => {
    const req = { headers: { 'user-agent': 'ua' } };
    const res = {};
    const issued = { accessToken: 'jwt' };
    service.createSession.mockResolvedValue(issued);
    await controller.createStaffSession(
      { token: 't' },
      req as never,
      res as never,
    );
    await controller.createCustomerSession(
      { token: 't' },
      req as never,
      res as never,
    );
    expect(service.createSession.mock.calls).toEqual([
      ['staff', 't', 'ua'],
      ['customer', 't', 'ua'],
    ]);
    expect(cookies.open.mock.calls).toEqual([
      [req, res, 'deskly_rt_staff', issued],
      [req, res, 'deskly_rt_customer', issued],
    ]);
  });
});
