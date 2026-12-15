import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CompanyController } from './controller/company.controller.js';
import { CreateCompanyDto } from './dto/create.company.dto.js';
import { ListCompaniesQueryDto } from './dto/list.companies.query.dto.js';
import { UpdateCompanyDto } from './dto/update.company.dto.js';
import { CustomerAccessMode } from './enums/customer_access_mode.js';
import { CompanyService } from './services/company.service.js';

const errors = async (type: new () => object, value: object) =>
  (await validate(plainToInstance(type, value))).map((e) => e.property);

describe('Company birimleri', () => {
  it('DTO kurucu bilgisini zorunlu tutar', async () => {
    expect(await errors(CreateCompanyDto, { name: 'a' })).toContain('founder');
    expect(
      await errors(CreateCompanyDto, {
        name: 'a',
        founder: { fullName: '', email: 'x' },
      }),
    ).toEqual(['founder']);
    expect(
      await errors(CreateCompanyDto, {
        name: 'a',
        founder: { fullName: 'F' },
      }),
    ).toEqual([]);
  });

  it('erişim modu olarak yalnızca RESTRICTED ve OPEN kabul edilir', async () => {
    for (const customerAccessMode of [
      CustomerAccessMode.RESTRICTED,
      CustomerAccessMode.OPEN,
    ]) {
      expect(await errors(UpdateCompanyDto, { customerAccessMode })).toEqual(
        [],
      );
    }
    expect(
      await errors(UpdateCompanyDto, {
        customerAccessMode: CustomerAccessMode.SITE_ACCOUNT,
      }),
    ).toEqual(['customerAccessMode']);
  });

  it('güncelleme ve liste DTO sınırları', async () => {
    expect(await errors(UpdateCompanyDto, { name: null })).toEqual(['name']);
    expect(await errors(UpdateCompanyDto, { customerAccessMode: 'X' })).toEqual(
      ['customerAccessMode'],
    );
    for (const autoCloseHours of [0, -1, 169, 1.5, '24', null]) {
      expect(await errors(UpdateCompanyDto, { autoCloseHours })).toEqual([
        'autoCloseHours',
      ]);
    }
    for (const autoCloseHours of [1, 168]) {
      expect(await errors(UpdateCompanyDto, { autoCloseHours })).toEqual([]);
    }
    expect(await errors(ListCompaniesQueryDto, { limit: '101' })).toEqual([
      'limit',
    ]);
  });

  it('create iki kaydı aynı transaction yöneticisiyle yazar', async () => {
    const manager = {
      findOneByOrFail: vi.fn().mockResolvedValue({ id: 'h', email: 'f@x.com' }),
      create: vi.fn((_, value) => value),
      save: vi
        .fn()
        .mockResolvedValueOnce({ id: 'c', name: 'a' })
        .mockResolvedValueOnce({ id: 'u', email: 'f@x.com', fullName: 'F' }),
    };
    const dataSource = {
      transaction: vi.fn((work: (m: unknown) => unknown) => work(manager)),
    };
    const service = new CompanyService({} as never, dataSource as never);
    const result = await service.create('h', {
      name: 'a',
      founder: { fullName: 'F' },
    });
    expect(dataSource.transaction).toHaveBeenCalledOnce();
    expect(manager.save.mock.calls[1][1]).toMatchObject({
      companyId: 'c',
      role: 'FOUNDER',
      email: 'f@x.com',
      accountId: 'h',
    });
    expect(result.founder).toMatchObject({ id: 'u' });
  });

  it('public görünüm yalnızca aktif şirketin üç alanını seçer', async () => {
    const findOne = vi.fn().mockResolvedValueOnce({ id: 'c' });
    const service = new CompanyService({ findOne } as never, {} as never);
    await expect(service.findPublic('c')).resolves.toEqual({ id: 'c' });
    expect(findOne).toHaveBeenCalledWith({
      select: { id: true, name: true, customerAccessMode: true },
      where: { id: 'c', isActive: true },
    });
    findOne.mockResolvedValueOnce(null);
    await expect(service.findPublic('c')).rejects.toThrow(NotFoundException);
  });

  it('controller başka şirketin kimliğini 404 yapar', () => {
    const service = { findOne: vi.fn(), deactivate: vi.fn() };
    const controller = new CompanyController(service as never);
    const auth = { type: 'staff', id: 'u', companyId: 'a' } as never;
    expect(() => controller.findOne(auth, 'b')).toThrow(NotFoundException);
    expect(() => controller.deactivate(auth, 'b')).toThrow(NotFoundException);
    expect(service.findOne).not.toHaveBeenCalled();
    void controller.findOne(auth, 'A');
    expect(service.findOne).toHaveBeenCalledWith('a');
  });
});
