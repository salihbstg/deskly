import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { StaffTicketController } from './controllers/staff-ticket.controller.js';
import { ListTicketsQueryDto } from './dto/list-tickets.query.dto.js';
import { TicketQueryService } from './services/ticket-query.service.js';

const errors = async (value: object) =>
  (await validate(plainToInstance(ListTicketsQueryDto, value))).map(
    (e) => e.property,
  );

describe('Ticket okuma birimleri', () => {
  it('sorgu filtrelerini doğrular', async () => {
    expect(await errors({})).toEqual([]);
    expect(await errors({ assigneeId: 'none', status: 'CLOSED' })).toEqual([]);
    expect(
      await errors({
        status: 'x',
        categoryId: '',
        assigneeId: '1',
        limit: '101',
      }),
    ).toEqual(
      expect.arrayContaining(['limit', 'status', 'categoryId', 'assigneeId']),
    );
  });

  it('arama ve tarih filtrelerini kabul eder; e-postayı normalize eder', async () => {
    expect(
      await errors({
        ticketId: '2f1c1c1e-7b7a-4c39-9a51-0c1b2a3d4e5f',
        email: ' Ali@ ',
        subject: 'fatura',
        createdFrom: '2026-01-01T00:00:00+03:00',
        createdTo: '2026-01-01T00:00:00.000001+03:00',
      }),
    ).toEqual([]);
    expect(await errors({ createdFrom: '2026-01-01T10:00Z' })).toEqual([]);
    expect(
      plainToInstance(ListTicketsQueryDto, { email: ' Ali@X.com ' }).email,
    ).toBe('ali@x.com');
  });

  it.each([
    ['ticketId', 'abc'],
    ['email', '   '],
    ['email', 'a'.repeat(255)],
    ['email', ['a', 'b']],
    ['email', 'a\u0000'],
    ['subject', ''],
    ['subject', 'a'.repeat(201)],
    ['subject', ['a', 'b']],
    ['subject', '\u0000'],
    ['createdFrom', '2026-01-01'],
    ['createdFrom', '2026-01-01T10:00:00'],
    ['createdFrom', '2026-02-30T10:00:00Z'],
    ['createdFrom', '0000-01-01T10:00:00Z'],
    ['createdTo', '2026-01-01T10:00:00+23:00'],
    ['createdTo', 'dün'],
  ])('%s=%s reddedilir', async (field, value) => {
    expect(await errors({ [field]: value })).toEqual([field]);
  });

  it('ters veya eşit tarih aralığını reddeder', async () => {
    for (const [createdFrom, createdTo] of [
      ['2026-01-02T00:00:00Z', '2026-01-01T00:00:00Z'],
      ['2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
      // Aynı an, farklı saat dilimi.
      ['2026-01-01T03:00:00+03:00', '2026-01-01T00:00:00Z'],
    ]) {
      expect(await errors({ createdFrom, createdTo })).toEqual(['createdTo']);
    }
  });

  it('bulunamayan ticket 404 ve sorgu şirketle sınırlı', async () => {
    const manager = { findOneBy: vi.fn().mockResolvedValue(null) };
    const service = new TicketQueryService(
      {
        transaction: (_: string, work: (m: typeof manager) => unknown) =>
          work(manager),
      } as never,
      {} as never,
    );
    await expect(service.findOne('c', 't')).rejects.toThrow(NotFoundException);
    expect(manager.findOneBy.mock.calls[0][1]).toEqual({
      id: 't',
      companyId: 'c',
    });
  });

  it('controller şirketi oturumdan alır', () => {
    const service = { findAll: vi.fn(), findOne: vi.fn() };
    const controller = new StaffTicketController(
      service as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const auth = { type: 'staff', id: 'u', companyId: 'c' } as never;
    void controller.findAll(auth, {} as never);
    void controller.findOne(auth, 't');
    expect(service.findAll).toHaveBeenCalledWith('c', {});
    expect(service.findOne).toHaveBeenCalledWith('c', 't');
  });
});
