import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { DataSource, In } from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { TicketStatusHistory } from '../entities/ticket-status-history.entity.js';
import { Ticket } from '../entities/ticket.entity.js';
import { StatusChangeActorType } from '../enums/status-change-actor-type.enum.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';

export const AUTO_CLOSE_COMPANIES = 50;
export const AUTO_CLOSE_TICKETS = 100;

export interface AutoCloseReport {
  closed: number;
  /** Ticket kapatılan şirket sayısı. */
  companies: number;
  /** Şirket satırı başka bir işlemde kilitli olduğu için sonraki tura kalan. */
  skipped: number;
  failed: number;
}

/**
 * Süresi dolan RESOLVED ticket'ları SYSTEM olarak kapatır. Her şirket ayrı
 * transaction'dır; kilit sırası Company → Ticket. Şirket satırı kilitliyse
 * (kullanıcı işlemi veya başka bir uygulama örneği) şirket bu turda atlanır.
 * Süre veritabanı saatiyle karşılaştırılır; trg_tickets_auto_close_due da
 * onu kullanır.
 */
@Injectable()
export class TicketAutoCloseService {
  private readonly logger = new Logger(TicketAutoCloseService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationService,
    private readonly config: ConfigService,
  ) {}

  @Interval(60_000)
  async tick(): Promise<void> {
    const disabled = this.config.get('TICKET_AUTO_CLOSE_ENABLED') === 'false';
    if (this.running || disabled) return;
    this.running = true;
    try {
      const { closed, companies, skipped, failed } = await this.closeDue();
      if (closed || skipped || failed) {
        this.logger.log(
          `Otomatik kapanma: ${closed} ticket (${companies} şirket), ` +
            `${skipped} şirket kilitli olduğu için ertelendi, ${failed} şirkette hata.`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Otomatik kapanma turu başarısız: ${(error as Error).name}`,
      );
    } finally {
      this.running = false;
    }
  }

  async closeDue(): Promise<AutoCloseReport> {
    // Kilitsiz aday listesi; koşullar şirket kilidi altında yeniden denetlenir.
    const candidates: { company_id: string }[] = await this.dataSource.query(
      `SELECT t.company_id FROM tickets t
       JOIN companies c ON c.id = t.company_id
       WHERE t.status = 'RESOLVED' AND t.auto_close_at <= now() AND c.is_active
       GROUP BY t.company_id
       ORDER BY min(t.auto_close_at), t.company_id
       LIMIT $1`,
      [AUTO_CLOSE_COMPANIES],
    );
    const report: AutoCloseReport = {
      closed: 0,
      companies: 0,
      skipped: 0,
      failed: 0,
    };
    for (const { company_id: companyId } of candidates) {
      try {
        const closed = await this.closeCompany(companyId);
        if (closed === null) report.skipped += 1;
        else if (closed > 0) {
          report.companies += 1;
          report.closed += closed;
        }
      } catch (error) {
        report.failed += 1;
        this.logger.error(
          `Şirket ${companyId} otomatik kapanması geri alındı: ${(error as Error).name}`,
        );
      }
    }
    return report;
  }

  /** null: şirket satırı kilitli, sonraki turda denenir. */
  private closeCompany(companyId: string): Promise<number | null> {
    return this.dataSource.transaction(async (manager) => {
      const company = await manager
        .createQueryBuilder(Company, 'c')
        .where('c.id = :companyId', { companyId })
        .setLock('for_no_key_update')
        .setOnLocked('skip_locked')
        .getOne();
      if (!company) return null;
      if (!company.isActive) return 0;

      const tickets = await manager
        .createQueryBuilder(Ticket, 't')
        .where('t.companyId = :companyId', { companyId })
        .andWhere('t.status = :status', { status: TicketStatus.RESOLVED })
        .andWhere('t.autoCloseAt <= now()')
        .orderBy('t.autoCloseAt')
        .addOrderBy('t.id')
        .limit(AUTO_CLOSE_TICKETS)
        .setLock('pessimistic_write')
        .getMany();
      if (!tickets.length) return 0;

      // resolvedAt korunur; CHECK yalnızca autoCloseAt'in boşalmasını ister.
      await manager.update(
        Ticket,
        {
          companyId,
          id: In(tickets.map(({ id }) => id)),
          status: TicketStatus.RESOLVED,
        },
        {
          status: TicketStatus.CLOSED,
          closedAt: () => 'now()',
          autoCloseAt: null,
        },
      );
      await manager.insert(
        TicketStatusHistory,
        tickets.map(({ id }) => ({
          companyId,
          ticketId: id,
          previousStatus: TicketStatus.RESOLVED,
          newStatus: TicketStatus.CLOSED,
          actorType: StatusChangeActorType.SYSTEM,
        })),
      );
      for (const ticket of tickets) {
        await this.notifications.enqueue(manager, {
          companyId,
          ticketId: ticket.id,
          type: NotificationType.STATUS_CHANGED,
          recipientEmail: ticket.requesterEmail,
        });
      }
      return tickets.length;
    });
  }
}
