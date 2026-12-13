import { AuthController } from './auth.controller.js';

describe('AuthController', () => {
  const service = { requestLogin: vi.fn(), createSession: vi.fn() };
  const controller = new AuthController(service as never);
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

  it('oturum isteklerini hesap türüyle iletir', () => {
    void controller.createStaffSession({ token: 't' });
    void controller.createCustomerSession({ token: 't' });
    expect(service.createSession.mock.calls).toEqual([
      ['staff', 't'],
      ['customer', 't'],
    ]);
  });
});
