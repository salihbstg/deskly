import { EmailChangeService } from './email-change.service.js';

describe('EmailChangeService.request', () => {
  it('aynı bekleyen adreste önce eskiyi iptal eder, sonra yeni istek yazar', async () => {
    const calls: string[] = [];
    const record = (name: string) =>
      vi.fn(() => {
        calls.push(name);
        return Promise.resolve();
      });
    const manager = {
      find: vi.fn().mockResolvedValue([]),
      existsBy: vi.fn().mockResolvedValue(false),
      update: record('bildirim iptali'),
    };
    const tokens = { expireAll: record('token iptali') };
    const notifications = { enqueue: record('yeni istek') };
    const service = new EmailChangeService(
      {} as never,
      tokens as never,
      notifications as never,
    );
    const customer = {
      id: '1',
      companyId: 'c',
      email: 'a@b.com',
      pendingEmail: 'y@b.com',
    };

    await service.request(manager as never, customer as never, 'y@b.com');

    // Sıra önemlidir: worker ile aynı kilit sırası (bildirim → token).
    expect(calls).toEqual(['bildirim iptali', 'token iptali', 'yeni istek']);
    expect(customer.pendingEmail).toBe('y@b.com');
  });
});
