import type { createTestApp } from './test-app.js';

type Context = Awaited<ReturnType<typeof createTestApp>>;

/**
 * Şirket satırını dışarıdan kilitleyip istekleri sırayla kuyruğa sokar: her istek
 * guard'ı geçip kilitte bekledikten sonra sıradaki gönderilir.
 */
export async function queued(
  context: Context,
  companyId: string,
  requests: (() => PromiseLike<{ status: number }>)[],
): Promise<number[]> {
  const lock = context.db.createQueryRunner();
  await lock.startTransaction();
  await lock.query('SELECT 1 FROM companies WHERE id=$1 FOR UPDATE', [
    companyId,
  ]);
  const pending: Promise<number>[] = [];
  try {
    for (const send of requests) {
      pending.push(Promise.resolve(send().then((r) => r.status)));
      await vi.waitFor(async () => {
        const [{ count }] = await context.db.query(
          `SELECT count(*)::int count FROM pg_stat_activity
           WHERE datname=current_database() AND wait_event_type='Lock'`,
        );
        expect(count).toBe(pending.length);
      });
    }
  } finally {
    await lock.commitTransaction();
    await lock.release();
  }
  return Promise.all(pending);
}
