import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { LinkTarget } from '../link-target.js';
import { EmailNotification } from '../entities/email-notification.entity.js';
import { NotificationStatus } from '../enums/notification-status.enum.js';
import { NotificationType } from '../enums/notification-type.enum.js';

@Injectable()
export class NotificationService {
  /** Outbox kaydı, çağıranın transaction'ı içinde yazılır. */
  async enqueue(
    manager: EntityManager,
    notification: {
      /** Yalnızca hesap e-postalarında null. */
      companyId: string | null;
      type: NotificationType;
      recipientEmail: string;
      ticketId: string | null;
      /** Yalnızca hesap e-postası değişikliğinde. */
      accountId?: string;
      /** Yalnızca hesap kurulumu ve parola sıfırlamada. */
      target?: LinkTarget | null;
    },
  ): Promise<void> {
    await manager.insert(EmailNotification, notification);
  }

  /**
   * Ticket'ın ataması değişirken, aynı transaction'da, henüz gönderilmemiş
   * geçersiz atama bildirimlerini iptal eder: tüm "atandı" kayıtları ve yeni
   * atanana ait "devredildi" kaydı.
   */
  async cancelStaleAssignments(
    manager: EntityManager,
    ticket: { companyId: string; ticketId: string },
    newAssigneeEmail: string | null,
  ): Promise<void> {
    const pending = { ...ticket, status: NotificationStatus.PENDING };
    const cancelled = {
      status: NotificationStatus.FAILED,
      nextAttemptAt: null,
      lastError: 'Gönderim iptal edildi: atama değişti.',
    };
    await manager.update(
      EmailNotification,
      { ...pending, type: NotificationType.TICKET_ASSIGNED },
      cancelled,
    );
    if (!newAssigneeEmail) return;
    await manager.update(
      EmailNotification,
      {
        ...pending,
        type: NotificationType.TICKET_UNASSIGNED,
        recipientEmail: newAssigneeEmail,
      },
      cancelled,
    );
  }
}
