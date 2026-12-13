import { ArgumentsHost, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { QueryFailedError } from 'typeorm';
import { streamError } from '../../ticket/attachments/attachment-download.js';
import { DatabaseErrorFilter } from '../database-error.filter.js';
import { loggablePath } from '../request-context.js';
import { ApiExceptionFilter } from './api-exception.filter.js';

/** E2E'de üretilemeyen hatalar. */
describe('ApiExceptionFilter', () => {
  let replied: HttpException[];

  beforeEach(() => {
    replied = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(BaseExceptionFilter.prototype, 'catch').mockImplementation(
      (exception) => {
        replied.push(exception as HttpException);
      },
    );
  });
  afterEach(() => vi.restoreAllMocks());

  const run = (filter: ApiExceptionFilter, error: unknown) => {
    filter.catch(error, {} as ArgumentsHost);
    return replied.at(-1)!.getResponse();
  };
  const query = (code: string) =>
    new QueryFailedError('SELECT 1', [], Object.assign(new Error(), { code }));

  it.each([
    ['40001', 409, 'RESOURCE_CONFLICT'],
    ['40P01', 409, 'RESOURCE_CONFLICT'],
    ['57P01', 503, 'SERVICE_UNAVAILABLE'],
    ['08006', 503, 'SERVICE_UNAVAILABLE'],
    ['22P02', 500, 'INTERNAL_SERVER_ERROR'],
  ])('PostgreSQL %s → %i', (sqlState, statusCode, code) => {
    expect(run(new DatabaseErrorFilter(), query(sqlState))).toMatchObject({
      statusCode,
      code,
    });
  });

  it('sürücüden sarmalanmadan gelen bağlantı hatası 503', () => {
    const error = Object.assign(new Error('10.0.0.5:5432'), {
      code: 'ECONNREFUSED',
    });
    const body = run(new ApiExceptionFilter(), error);
    expect(body).toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
    expect(JSON.stringify(body)).not.toContain('10.0.0.5');
  });

  it('Error olmayan değer de standart 500 olur', () => {
    expect(run(new ApiExceptionFilter(), undefined)).toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  it('log yolunda UUID dışındaki değerler gizlenir', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    expect(loggablePath(`/tickets/${id}/a@x.com/tok3n`)).toBe(
      `/tickets/${id}/:x/:x`,
    );
  });

  it.each([false, true])(
    'indirme akışı hatası ayrıntı sızdırmaz (headersSent=%s)',
    (headersSent) => {
      const reply = {
        destroyed: false,
        headersSent,
        statusCode: 200,
        send: vi.fn(),
        end: vi.fn(),
        destroy: vi.fn(),
        setHeader: vi.fn(),
        removeHeader: vi.fn(),
      };
      streamError(new Error('https://gizli-adres'), reply);
      if (headersSent) {
        expect(reply.destroy).toHaveBeenCalled();
        expect(reply.send).not.toHaveBeenCalled();
      } else {
        expect(reply.statusCode).toBe(503);
        const body = reply.send.mock.calls[0][0] as string;
        expect(JSON.parse(body).code).toBe('STORAGE_UNAVAILABLE');
        expect(body).not.toContain('gizli');
      }
    },
  );
});
