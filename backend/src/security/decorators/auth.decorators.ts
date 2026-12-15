import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { AuthContext } from '../auth.types.js';

export const IS_PUBLIC = 'auth:public';
export const ROLES = 'auth:roles';
export const REQUESTERS = 'auth:requesters';

/** Route kimlik doğrulaması istemez. Dekoratörsüz route'lar reddedilir. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** Route'u müşteri ve misafire açar; personel rolleri @Roles ile belirlenir. */
export const Requesters = () => SetMetadata(REQUESTERS, true);

export const ACCOUNTS = 'auth:accounts';
/** Route'u hesap oturumuna açar; hesap oturumu başka hiçbir route'a giremez. */
export const Accounts = () => SetMetadata(ACCOUNTS, true);

export const ALLOW_ANONYMOUS = 'auth:anonymous';
/**
 * Authorization başlığı yoksa geçirir (auth boş kalır); varsa normal doğrulanır.
 * Kimliksiz isteğin yetkisini servis denetlemelidir.
 */
export const AllowAnonymous = () => SetMetadata(ALLOW_ANONYMOUS, true);

export const CurrentAuth = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthContext =>
    context.switchToHttp().getRequest<{ auth: AuthContext }>().auth,
);
