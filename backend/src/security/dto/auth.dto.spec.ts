import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateSessionDto,
  LoginRequestDto,
  SessionScopeDto,
} from './auth.dto.js';

const companyId = '3f2b8a1e-5c4d-4e6f-9a7b-1c2d3e4f5a6b';
const errors = async (type: new () => object, value: object) =>
  (await validate(plainToInstance(type, value))).map((e) => e.property);

describe('Auth DTO', () => {
  it('e-postayı normalize eder', () => {
    const dto = plainToInstance(LoginRequestDto, {
      companyId,
      email: '  A@B.Com ',
    });
    expect(dto.email).toBe('a@b.com');
  });

  it('geçersiz alanları reddeder', async () => {
    expect(await errors(LoginRequestDto, { companyId: '1', email: 5 })).toEqual(
      ['companyId', 'email'],
    );
    expect(await errors(CreateSessionDto, { token: 'kısa' })).toEqual([
      'token',
    ]);
  });

  it('yalnızca misafir ve hesap oturumu yenilenir', async () => {
    for (const type of ['staff', 'customer']) {
      expect(await errors(SessionScopeDto, { type })).toEqual(['type']);
    }
    expect(await errors(SessionScopeDto, { type: 'account' })).toEqual([]);
  });
});
