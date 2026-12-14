import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { TicketStatus } from '../../ticket/enums/ticket-status.enum.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { AuthContext, GuestJwtPayload, JwtPayload } from '../auth.types.js';
import {
  ALLOW_ANONYMOUS,
  IS_PUBLIC,
  REQUESTERS,
  ROLES,
} from '../decorators/auth.decorators.js';
import { ErrorCode } from '../../common/errors/error-code.js';

/**
 * Varsayılan olarak her route'u reddeder. Rol ve aktiflik her istekte
 * veritabanından okunur; pasifleştirme JWT süresini beklemeden etkilidir.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Customer)
    private readonly customers: Repository<Customer>,
    @InjectRepository(Company)
    private readonly companies: Repository<Company>,
    @InjectRepository(Ticket)
    private readonly tickets: Repository<Ticket>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      auth?: AuthContext;
    }>();
    if (
      request.headers.authorization === undefined &&
      this.reflector.getAllAndOverride<boolean>(ALLOW_ANONYMOUS, targets)
    ) {
      return true;
    }
    const auth = await this.authenticate(request.headers.authorization);
    request.auth = auth;

    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES, targets);
    if (auth.type === 'staff') {
      if (roles?.includes(auth.role)) return true;
    } else if (this.reflector.getAllAndOverride<boolean>(REQUESTERS, targets)) {
      return true;
    }
    throw new ForbiddenException();
  }

  private async authenticate(header?: string): Promise<AuthContext> {
    const [scheme, token] = header?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();

    let payload: JwtPayload | GuestJwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload | GuestJwtPayload>(
        token,
      );
    } catch (error) {
      const expired = (error as Error).name === 'TokenExpiredError';
      throw new UnauthorizedException(
        expired ? 'Oturum süresi doldu.' : 'Oturum geçersiz.',
        {
          errorCode: expired
            ? ErrorCode.TOKEN_EXPIRED
            : ErrorCode.INVALID_TOKEN,
        },
      );
    }

    const companyActive = await this.companies.existsBy({
      id: payload.companyId,
      isActive: true,
    });
    if (!companyActive) throw new UnauthorizedException();

    if (payload.type === 'guest') {
      const { sub, companyId, ticketId } = payload;
      // ticketId yoksa TypeORM koşulu yok sayardı.
      if (ticketId && sub === ticketId) {
        const ticket = await this.tickets.findOne({
          select: { id: true, status: true },
          where: { id: ticketId, companyId, accessVersion: payload.ver ?? 0 },
        });
        // CLOSED ticket için misafir erişimi yoktur; eski JWT de geçmez.
        // Neden yalnızca hâlâ geçerli sürümdeki token sahibine söylenir.
        if (ticket?.status === TicketStatus.CLOSED) {
          throw new UnauthorizedException(
            'Bu destek talebi kapatıldığı için artık erişilemiyor.',
            { errorCode: ErrorCode.TICKET_CLOSED },
          );
        }
        if (ticket) {
          return { type: 'guest', id: ticketId, companyId, ticketId };
        }
      }
      throw new UnauthorizedException();
    }

    const where = {
      id: payload.sub,
      companyId: payload.companyId,
      isActive: true,
    };
    if (payload.type === 'staff') {
      const user = await this.users.findOneBy(where);
      if (user) {
        const { id, companyId, role } = user;
        return { type: 'staff', id, companyId, role };
      }
    } else if (payload.type === 'customer') {
      const customer = await this.customers.findOneBy(where);
      if (customer && customer.sessionVersion === (payload.ver ?? 0)) {
        const { id, companyId } = customer;
        return { type: 'customer', id, companyId };
      }
    }
    throw new UnauthorizedException();
  }
}
