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
