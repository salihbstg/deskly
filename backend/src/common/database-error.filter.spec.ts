import { ArgumentsHost, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';
import { DatabaseErrorFilter } from './database-error.filter.js';

describe('DatabaseErrorFilter', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    new QueryFailedError(
      'INSERT INTO customers VALUES ($1)',
      ['gizli@x.com'],
      Object.assign(new Error('invalid input: "gizli@x.com"'), {
        code: '22P02',
      }),
    ),
    new EntityNotFoundError('Customer', { email: 'gizli@x.com' }),
  ])('kişisel veriyi loglamaz ve 500 döner: %s', (error) => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const reply = vi
      .spyOn(BaseExceptionFilter.prototype, 'catch')
      .mockImplementation(() => {});

    new DatabaseErrorFilter().catch(error, {} as ArgumentsHost);

    expect(JSON.stringify(log.mock.calls)).not.toContain('gizli@x.com');
    expect(reply.mock.calls[0][0]).toMatchObject({ status: 500 });
  });
});
