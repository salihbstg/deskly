import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { MeController } from './me.controller.js';

const account = {
  email: 'a@x.com',
  fullName: 'Ada',
  passwordHash: 'gizli',
};

describe('MeController', () => {
  const findOneByOrFail = vi.fn((entity: unknown, _where: object) =>
    Promise.resolve(entity === Company ? { name: 'Acme' } : account),
  );
  const controller = new MeController({
    manager: { findOneByOrFail },
  } as never);
  const company = { companyId: 'c', companyName: 'Acme' };

  beforeEach(() => findOneByOrFail.mockClear());

  it.each([UserRole.FOUNDER, UserRole.EMPLOYEE])(
    '%s için yalnızca izinli alanları döner',
    async (role) => {
      await expect(
        controller.me({ type: 'staff', id: 'u', companyId: 'c', role }),
      ).resolves.toEqual({
        ...company,
        type: 'STAFF',
        userId: 'u',
        role,
        email: 'a@x.com',
        fullName: 'Ada',
      });
      expect(findOneByOrFail).toHaveBeenCalledWith(User, {
        id: 'u',
        companyId: 'c',
      });
    },
  );

  it('müşteriyi oturumdaki şirket kapsamında okur', async () => {
    await expect(
      controller.me({ type: 'customer', id: 'm', companyId: 'c' }),
    ).resolves.toEqual({
      ...company,
      type: 'CUSTOMER',
      customerId: 'm',
      email: 'a@x.com',
      fullName: 'Ada',
    });
    expect(findOneByOrFail).toHaveBeenCalledWith(Customer, {
      id: 'm',
      companyId: 'c',
    });
  });

  it('misafir için hesap okumaz', async () => {
    await expect(
      controller.me({
        type: 'guest',
        id: 't',
        companyId: 'c',
        ticketId: 't',
      }),
    ).resolves.toEqual({ ...company, type: 'GUEST', ticketId: 't' });
    expect(findOneByOrFail.mock.calls).toEqual([[Company, { id: 'c' }]]);
  });
});
