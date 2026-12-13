import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager, Not } from 'typeorm';
import { conflictOnDuplicate } from '../../common/unique-violation.js';
import { CategoryService } from '../../category/services/category.service.js';
import { Company } from '../../company/entities/company.entity.js';
import { CustomerAccessMode } from '../../company/enums/customer_access_mode.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { BlockedEmailService } from '../../customer/services/blocked-email.service.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { VerificationPurpose } from '../../email/enums/verification-purpose.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { TokenService } from '../../email/services/token.service.js';
import type { RequesterContext } from '../../security/auth.types.js';
import { User } from '../../user/entities/user.entity.js';
import { AttachmentService } from '../attachments/attachment.service.js';
import { CreateTicketDto } from '../dto/create-ticket.dto.js';
import { TicketMessage } from '../entities/ticket-message.entity.js';
import { TicketStatusHistory } from '../entities/ticket-status-history.entity.js';
import { Ticket } from '../entities/ticket.entity.js';
import { MessageSenderType } from '../enums/message-sender-type.enum.js';
import { StatusChangeActorType } from '../enums/status-change-actor-type.enum.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';
import { TicketAssignmentService } from './ticket-assignment.service.js';
import { ticketView } from './ticket-view.js';
import { ErrorCode } from '../../common/errors/error-code.js';

const DUPLICATE = 'Bu adres için kapanmamış bir ticket zaten var.';
const invalidToken = () =>
  new UnauthorizedException('Bağlantı geçersiz veya süresi dolmuş.', {
    errorCode: ErrorCode.VERIFICATION_LINK_INVALID,
  });

@Injectable()
export class TicketCreationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tokens: TokenService,
    private readonly notifications: NotificationService,
    private readonly blockedEmails: BlockedEmailService,
    private readonly categories: CategoryService,
    private readonly assignments: TicketAssignmentService,
    private readonly attachments: AttachmentService,
  ) {}

  /**
   * `auth` yoksa istek misafirindir ve doğrulama token'ı taşımalıdır. Token
   * tüketimi dahil her şey tek transaction'dadır.
   */
  async create(
    auth: RequesterContext | undefined,
    dto: CreateTicketDto,
    uploads?: Express.Multer.File[],
  ) {
    if (auth && auth.type !== 'customer') throw new ForbiddenException();
    if (auth && dto.verificationToken) {
      throw new BadRequestException('Oturumla birlikte token gönderilmez.');
    }
    if (!auth && !dto.verificationToken) throw new UnauthorizedException();

    const files = await this.attachments.prepare(uploads);
    // Yalnızca dosyalar yüklenmeden önce gerekir; aksi halde kullanılmaz.
    const uploadCompanyId = files.count ? await this.precheck(auth, dto) : '';
    return files
      .run(uploadCompanyId, (body) =>
        this.dataSource.transaction(
          body(async (manager) => {
            const verified = auth
              ? null
              : await this.consume(manager, dto.verificationToken!);
            const companyId = auth?.companyId ?? verified!.companyId;
            const company = await this.activeCompany(manager, companyId, true);
            const { customer, email } = auth
              ? await this.customer(manager, company, auth.id)
              : await this.guest(manager, company, verified!.email);

            // Doğrulama bağlantısını kullanmak adresin sahipliğini kanıtlar.
            if (customer && !customer.emailVerifiedAt) {
              await manager.update(
                Customer,
                { id: customer.id, companyId },
                { emailVerifiedAt: new Date() },
              );
            }
            await this.assertAllowed(manager, companyId, email, dto);

            // Aktif ticket tekilliğini iki kısmi unique index korur (409).
            const ticket = await manager.save(Ticket, {
              companyId,
              categoryId: dto.categoryId,
              customerId: customer?.id ?? null,
              assigneeId: null,
              requesterEmail: email,
              subject: dto.subject,
              status: TicketStatus.OPEN,
            });
            const message = await manager.save(TicketMessage, {
              companyId,
              ticketId: ticket.id,
              senderType: MessageSenderType.CUSTOMER,
              senderEmail: email,
              body: dto.message,
            });
            await files.attach(manager, ticket, message.id);
            await manager.insert(TicketStatusHistory, {
              companyId,
              ticketId: ticket.id,
              newStatus: TicketStatus.OPEN,
              actorType: StatusChangeActorType.CUSTOMER,
              changedByEmail: email,
            });
            const assignee = await this.assignments.assignNew(manager, ticket);
            await this.notify(manager, ticket, assignee, !auth);
            return ticketView(ticket);
          }),
        ),
      )
      .catch(conflictOnDuplicate(DUPLICATE, ErrorCode.TICKET_ALREADY_ACTIVE));
  }

  /**
   * Reddedileceği belli isteğin dosyaları depoya gitmesin diye kilitsiz ön
   * eleme; aynı kontroller transaction'da tekrarlanır.
   */
  private async precheck(
    auth: RequesterContext | undefined,
    dto: CreateTicketDto,
  ): Promise<string> {
    const { manager } = this.dataSource;
    const verified = auth
      ? null
      : await this.tokens.peek(
          manager,
          dto.verificationToken!,
          VerificationPurpose.TICKET_CREATION,
        );
    if (!auth && !verified) throw invalidToken();
    const companyId = auth?.companyId ?? verified!.companyId;
    const company = await this.activeCompany(manager, companyId);
    const { customer, email } = auth
      ? await this.customer(manager, company, auth.id)
      : await this.guest(manager, company, verified!.email);
    await this.assertAllowed(manager, companyId, email, dto);
    const open = { companyId, status: Not(TicketStatus.CLOSED) };
    const duplicate = await manager.existsBy(Ticket, [
      { ...open, requesterEmail: email },
      ...(customer ? [{ ...open, customerId: customer.id }] : []),
    ]);
    if (duplicate)
      throw new ConflictException(DUPLICATE, {
        errorCode: ErrorCode.TICKET_ALREADY_ACTIVE,
      });
    return companyId;
  }

  private async assertAllowed(
    manager: EntityManager,
    companyId: string,
    email: string,
    { categoryId }: CreateTicketDto,
  ) {
    await this.blockedEmails.assertNotBlocked(manager, companyId, email);
    await this.categories.assertUsable(manager, companyId, categoryId);
  }

  private async consume(manager: EntityManager, raw: string) {
    const token = await this.tokens.consume(
      manager,
      raw,
      VerificationPurpose.TICKET_CREATION,
    );
    if (!token) throw invalidToken();
    return token;
  }

  private async activeCompany(
    manager: EntityManager,
    id: string,
    lock = false,
  ) {
    const company = await manager.findOne(Company, {
      where: { id },
      ...(lock && { lock: { mode: 'for_no_key_update' as const } }),
    });
    if (!company?.isActive)
      throw new ConflictException('Şirket pasif.', {
        errorCode: ErrorCode.COMPANY_INACTIVE,
      });
    if (company.customerAccessMode === CustomerAccessMode.SITE_ACCOUNT) {
      throw new ForbiddenException(
        'Site hesabı doğrulaması henüz desteklenmiyor.',
        { errorCode: ErrorCode.SITE_VERIFICATION_UNSUPPORTED },
      );
    }
    return company;
  }

  private async customer(manager: EntityManager, company: Company, id: string) {
    const customer = await manager.findOneBy(Customer, {
      id,
      companyId: company.id,
      isActive: true,
    });
    // Adresi değiştirilen müşterinin doğrulaması sıfırlanır.
    if (!customer?.emailVerifiedAt) throw new ForbiddenException();
    if (
      company.customerAccessMode === CustomerAccessMode.RESTRICTED &&
      !customer.approvedAt
    ) {
      throw new ForbiddenException('Müşteri hesabı onaylı değil.', {
        errorCode: ErrorCode.CUSTOMER_NOT_APPROVED,
      });
    }
    return { customer, email: customer.email };
  }

  private async guest(manager: EntityManager, company: Company, email: string) {
    if (company.customerAccessMode !== CustomerAccessMode.OPEN) {
      throw new ForbiddenException('Bu şirkette müşteri girişi gereklidir.', {
        errorCode: ErrorCode.CUSTOMER_LOGIN_REQUIRED,
      });
    }
    const customer = await manager.findOneBy(Customer, {
      companyId: company.id,
      email,
    });
    if (customer && !customer.isActive) throw new ForbiddenException();
    return { customer, email };
  }

  private async notify(
    manager: EntityManager,
    ticket: Ticket,
    assigneeId: string | null,
    isGuest: boolean,
  ) {
    const { companyId, id: ticketId } = ticket;
    await this.notifications.enqueue(manager, {
      companyId,
      ticketId,
      type: isGuest
        ? NotificationType.TICKET_ACCESS_LINK
        : NotificationType.TICKET_CREATED,
      recipientEmail: ticket.requesterEmail,
    });
    if (!assigneeId) return;
    const { email } = await manager.findOneByOrFail(User, {
      id: assigneeId,
      companyId,
    });
    await this.notifications.enqueue(manager, {
      companyId,
      ticketId,
      type: NotificationType.TICKET_ASSIGNED,
      recipientEmail: email,
    });
  }
}
