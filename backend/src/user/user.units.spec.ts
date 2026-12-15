import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UserController } from './controllers/user.controller.js';
import { ChangeRoleDto, CreateUserDto, UpdateUserDto } from './dto/user.dto.js';
import { UserRole } from './enums/user-role.enum.js';
import { UserService } from './services/user.service.js';

const errors = async (type: new () => object, value: object) =>
  (await validate(plainToInstance(type, value))).map((e) => e.property);

describe('User birimleri', () => {
  const manager = {
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    countBy: vi.fn(),
    existsBy: vi.fn(),
    save: vi.fn(),
    update: vi.fn(),
  };
  const assignments = {
    reassignFrom: vi.fn(),
    drainUnassigned: vi.fn(),
  };
  const service = new UserService(
    {
      manager,
      transaction: (work: (m: typeof manager) => unknown) => work(manager),
    } as never,
    assignments as never,
  );
  const founder = () => ({
    id: 'u',
    companyId: 'c',
    role: UserRole.FOUNDER,
    isActive: true,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    manager.existsBy.mockResolvedValue(true);
    manager.findOne.mockResolvedValue({ isActive: true });
  });

  it('DTO doğrular ve e-postayı normalize eder', async () => {
    expect(plainToInstance(CreateUserDto, { email: ' A@B.Com ' }).email).toBe(
      'a@b.com',
    );
    expect(
      await errors(CreateUserDto, { email: 'x', fullName: '', role: 'ADMIN' }),
    ).toEqual(['email', 'fullName', 'role']);
    expect(await errors(UpdateUserDto, {})).toEqual([]);
    expect(await errors(UpdateUserDto, { fullName: null })).toEqual([
      'fullName',
    ]);
    expect(await errors(ChangeRoleDto, {})).toEqual(['role']);
  });

  it('son aktif Founder pasifleştirilemez veya Employee yapılamaz', async () => {
    manager.findOneBy.mockImplementation(() => founder());
    manager.countBy.mockResolvedValue(1);
    await expect(service.deactivate('c', 'u', 'u')).rejects.toThrow(
      ConflictException,
    );
    await expect(
      service.changeRole('c', 'u', 'u', UserRole.EMPLOYEE),
    ).rejects.toThrow(ConflictException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('pasifleştirme kilit alır ve ticketları devreder', async () => {
    manager.findOneBy.mockResolvedValue({
      ...founder(),
      role: UserRole.EMPLOYEE,
    });
    await service.deactivate('c', 'u', 'u');
    expect(manager.findOne.mock.calls[0][1]).toMatchObject({
      where: { id: 'c' },
      lock: { mode: 'for_no_key_update' },
    });
    expect(assignments.reassignFrom).toHaveBeenCalledWith(manager, 'c', 'u');
    // Oturum iptali aynı transaction'da ve yalnızca bu kullanıcı için.
    expect(manager.update.mock.calls[0][1]).toMatchObject({
      companyId: 'c',
      userId: 'u',
    });
  });

  it('kilit altında Founder olmayan çağıran reddedilir', async () => {
    manager.existsBy.mockResolvedValue(false);
    await expect(service.deactivate('c', 'a', 'u')).rejects.toThrow(
      ForbiddenException,
    );
    expect(manager.findOneBy).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('pasif şirkette yazmaz', async () => {
    manager.findOne.mockResolvedValue({ isActive: false });
    await expect(service.deactivate('c', 'a', 'u')).rejects.toThrow(
      ConflictException,
    );
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('başka şirketin kullanıcısı 404 ve sorgu şirketle sınırlıdır', async () => {
    manager.findOneBy.mockResolvedValue(null);
    await expect(service.findOne('c', 'x')).rejects.toThrow(NotFoundException);
    expect(manager.findOneBy.mock.calls[0][1]).toEqual({
      id: 'x',
      companyId: 'c',
    });
  });

  it('controller şirketi yalnızca oturumdan alır', () => {
    const users = { create: vi.fn(), changeRole: vi.fn() };
    const controller = new UserController(users as never);
    const auth = { type: 'staff', id: 'u', companyId: 'c' } as never;
    const dto = { email: 'a@b.com', fullName: 'A' };
    void controller.create(auth, dto);
    void controller.changeRole(auth, 'x', { role: UserRole.EMPLOYEE });
    expect(users.create).toHaveBeenCalledWith('c', 'u', dto);
    expect(users.changeRole).toHaveBeenCalledWith('c', 'u', 'x', 'EMPLOYEE');
  });
});
