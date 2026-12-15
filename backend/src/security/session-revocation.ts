import { EntityManager, IsNull } from 'typeorm';
import { AuthSession } from './entities/auth-session.entity.js';

/**
 * Personelin tüm oturumlarını iptal eder; pasifleştirme ile aynı transaction'da
 * çağrılır ki yeniden etkinleştirme eski oturumları diriltmesin.
 */
export async function revokeStaffSessions(
  manager: EntityManager,
  companyId: string,
  userId: string,
): Promise<void> {
  await manager.update(
    AuthSession,
    { companyId, userId, revokedAt: IsNull() },
    { revokedAt: new Date(), revokeReason: 'DEACTIVATED' },
  );
}
