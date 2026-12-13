import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { EmailNotification } from '../entities/email-notification.entity.js';
import { NotificationType } from '../enums/notification-type.enum.js';

@Injectable()
export class NotificationService {
  /** Outbox kaydı, çağıranın transaction'ı içinde yazılır. */
  async enqueue(
    manager: EntityManager,
    notification: {
      companyId: string;
      type: NotificationType;
      recipientEmail: string;
      ticketId: string | null;
    },
  ): Promise<void> {
    await manager.insert(EmailNotification, notification);
  }
}
