import { compileModule } from '../../test/utils/compile-module.js';
import { Category } from '../category/entities/category.entity.js';
import { Ticket } from '../ticket/entities/ticket.entity.js';
import { MembershipService } from './services/membership.service.js';
import { SecurityModule } from './security.module.js';

describe('SecurityModule', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('bağımsız başlar', async () => {
    vi.stubEnv('JWT_SECRET', 's'.repeat(32));
    const moduleRef = await compileModule(SecurityModule, [Ticket, Category]);
    expect(moduleRef.get(MembershipService, { strict: false })).toBeDefined();
    await moduleRef.close();
  });

  it('kısa JWT_SECRET ile açılmaz', async () => {
    vi.stubEnv('JWT_SECRET', 'short');
    await expect(
      compileModule(SecurityModule, [Ticket, Category]),
    ).rejects.toThrow(/JWT_SECRET/);
  });
});
