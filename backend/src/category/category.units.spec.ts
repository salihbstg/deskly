import { ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CategoryController } from './controllers/category.controller.js';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto.js';
import { CategoryService } from './services/category.service.js';

const errors = async (type: new () => object, value: object) =>
  (await validate(plainToInstance(type, value))).map((e) => e.property);

describe('Category birimleri', () => {
  it('DTO adı kırpar ve sınırları uygular', async () => {
    expect(plainToInstance(CreateCategoryDto, { name: '  Fatura ' }).name).toBe(
      'Fatura',
    );
    for (const name of ['   ', 'a'.repeat(101), 5, undefined]) {
      expect(await errors(CreateCategoryDto, { name })).toEqual(['name']);
    }
    expect(await errors(UpdateCategoryDto, {})).toEqual([]);
    expect(await errors(UpdateCategoryDto, { name: null })).toEqual(['name']);
  });

  it('findActive pasif veya olmayan şirkette 404 verir ve liste sorgulamaz', async () => {
    const manager = {
      existsBy: vi.fn().mockResolvedValue(false),
      find: vi.fn(),
    };
    const service = new CategoryService({ manager } as never);
    await expect(service.findActive('c')).rejects.toThrow(NotFoundException);
    expect(manager.find).not.toHaveBeenCalled();
  });

  it('assertUsable pasif ve bulunamayan kategoriyi reddeder', async () => {
    const service = new CategoryService({} as never);
    const manager = { findOneBy: vi.fn().mockResolvedValue(null) };
    const call = () => service.assertUsable(manager as never, 'c', '1');
    await expect(call()).rejects.toThrow(NotFoundException);
    expect(manager.findOneBy.mock.calls[0][1]).toEqual({
      id: '1',
      companyId: 'c',
    });
    manager.findOneBy.mockResolvedValue({ isActive: false });
    await expect(call()).rejects.toThrow(ConflictException);
    manager.findOneBy.mockResolvedValue({ isActive: true });
    await expect(call()).resolves.toBeUndefined();
  });

  it('controller şirketi ve kullanıcıyı oturumdan alır', () => {
    const service = { create: vi.fn(), deactivate: vi.fn() };
    const controller = new CategoryController(service as never);
    const auth = { type: 'staff', id: 'u', companyId: 'c' } as never;
    void controller.create(auth, { name: 'a' });
    void controller.deactivate(auth, '1');
    expect(service.create).toHaveBeenCalledWith('c', 'u', { name: 'a' });
    expect(service.deactivate).toHaveBeenCalledWith('c', 'u', '1');
  });
});
