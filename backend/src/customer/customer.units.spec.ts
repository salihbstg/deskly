import { ConflictException, ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BlockedEmailController } from './controllers/blocked-email.controller.js';
import { CustomerController } from './controllers/customer.controller.js';
import {
  BlockEmailDto,
  CreateCustomerDto,
  UpdateCustomerDto,
} from './dto/customer.dto.js';
import { BlockedEmailService } from './services/blocked-email.service.js';
import { CustomerService } from './services/customer.service.js';

const errors = async (type: new () => object, value: object) =>
  (await validate(plainToInstance(type, value))).map((e) => e.property);
const auth = { type: 'staff', id: 'u', companyId: 'c' } as never;

describe('Customer birimleri', () => {
  it('DTO doğrular ve e-postayı normalize eder', async () => {
    expect(plainToInstance(BlockEmailDto, { email: ' A@B.Com ' }).email).toBe(
      'a@b.com',
    );
    expect(
      await errors(CreateCustomerDto, { email: 'x', fullName: '' }),
    ).toEqual(['email', 'fullName']);
    expect(await errors(UpdateCustomerDto, { email: null })).toEqual(['email']);
  });

  it('engelli müşterinin e-postası değiştirilemez', async () => {
    const manager = {
      findOne: vi
        .fn()
        .mockResolvedValueOnce({ isActive: true })
        .mockResolvedValue({ companyId: 'c', email: 'a@b.com' }),
      existsBy: vi.fn().mockResolvedValue(true),
      save: vi.fn(),
    };
    const service = new CustomerService(
      {
        transaction: (work: (m: typeof manager) => unknown) =>
          Promise.resolve(work(manager)),
      } as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.update('c', '1', 'u', { email: 'yeni@b.com' }),
    ).rejects.toThrow(ConflictException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it.each([
    [false, true, ForbiddenException],
    [true, false, ConflictException],
  ])(
    'aktif personel=%s, aktif şirket=%s ise yazmaz',
    async (staff, active, error) => {
      const manager = {
        findOne: vi.fn().mockResolvedValue({ isActive: active }),
        existsBy: vi.fn().mockResolvedValue(staff),
        delete: vi.fn(),
      };
      const service = new BlockedEmailService({
        transaction: (work: (m: typeof manager) => unknown) =>
          Promise.resolve(work(manager)),
      } as never);
      await expect(service.remove('c', '1', 'u')).rejects.toThrow(error);
      expect(manager.delete).not.toHaveBeenCalled();
    },
  );

  it('assertNotBlocked engelli adresi reddeder', async () => {
    const service = new BlockedEmailService({} as never);
    const manager = { existsBy: vi.fn().mockResolvedValue(true) };
    await expect(
      service.assertNotBlocked(manager as never, 'c', 'a@b.com'),
    ).rejects.toThrow(ForbiddenException);
    manager.existsBy.mockResolvedValue(false);
    await expect(
      service.assertNotBlocked(manager as never, 'c', 'a@b.com'),
    ).resolves.toBeUndefined();
  });

  it('controllerlar şirket ve kullanıcıyı oturumdan alır', () => {
    const customers = { create: vi.fn(), approve: vi.fn(), block: vi.fn() };
    const blocked = { block: vi.fn() };
    const controller = new CustomerController(customers as never);
    const dto = { email: 'a@b.com', fullName: 'A' };
    void controller.create(auth, dto);
    void controller.approve(auth, '1');
    void controller.block(auth, '1');
    void new BlockedEmailController(blocked as never).block(auth, dto);
    expect(customers.create).toHaveBeenCalledWith('c', 'u', dto);
    expect(customers.approve).toHaveBeenCalledWith('c', '1', 'u');
    expect(customers.block).toHaveBeenCalledWith('c', '1', 'u');
    expect(blocked.block).toHaveBeenCalledWith('c', 'a@b.com', 'u');
  });
});
