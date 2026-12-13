import { Logger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AttachmentService, AttachmentWrite } from './attachment.service.js';

describe('AttachmentWrite commit sonucu', () => {
  const run = async (error: Error) => {
    const storage = {
      createKey: () => 'key',
      commit: vi.fn(),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const logger = { error: vi.fn() };
    const write = new AttachmentWrite(
      [{ path: 'p', fileName: 'a.txt', mimeType: 'text/plain', sizeBytes: 1 }],
      storage as never,
      logger as unknown as Logger,
    );
    const manager = {
      query: () => Promise.resolve([{ count: 0, bytes: '0' }]),
      save: (_: unknown, value: object) => Promise.resolve(value),
    } as never;
    await expect(
      write.run('c', async (body) => {
        await body((m) =>
          write.attach(m, { id: 't', companyId: 'c' } as never, 'm'),
        )(manager);
        throw error;
      }),
    ).rejects.toBe(error);
    return { storage, logger };
  };
  const failed = (code: string) =>
    new QueryFailedError('COMMIT', [], Object.assign(new Error(), { code }));

  it.each([
    new Error('Connection terminated'),
    failed('08006'),
    failed('40003'),
    failed('57P01'),
  ])('belirsizse dosya silinmez: %o', async (error) => {
    const { storage, logger } = await run(error);
    expect(storage.remove).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it('sunucu reddettiyse dosya silinir', async () => {
    const { storage } = await run(failed('23514'));
    expect(storage.remove).toHaveBeenCalledWith('key');
  });

  it('10 MB üzeri dosya depoya gitmeden 413 alır', async () => {
    const storage = { commit: vi.fn() };
    const service = new AttachmentService({} as never, storage as never);
    await expect(
      service.prepare([{ size: 10_000_001 } as Express.Multer.File]),
    ).rejects.toMatchObject({ status: 413 });
    expect(storage.commit).not.toHaveBeenCalled();
  });
});
