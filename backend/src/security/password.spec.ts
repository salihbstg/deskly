import { hashPassword, verifyPassword } from './password.js';

describe('parola özeti', () => {
  it('tuzlu özet üretir ve yalnızca doğru parolayı kabul eder', async () => {
    const first = await hashPassword('dogru-at-pil-zimba');
    const second = await hashPassword('dogru-at-pil-zimba');
    expect(first).toMatch(/^scrypt\$32768\$8\$3\$[\w-]+\$[\w-]+$/);
    expect(first).not.toBe(second);
    await expect(verifyPassword('dogru-at-pil-zimba', first)).resolves.toBe(
      true,
    );
    await expect(verifyPassword('dogru-at-pil-zimbA', first)).resolves.toBe(
      false,
    );
  });

  it('aynı karakterin farklı Unicode yazımını aynı parola sayar', async () => {
    const stored = await hashPassword('çok-gizli-parola'.normalize('NFC'));
    await expect(
      verifyPassword('çok-gizli-parola'.normalize('NFD'), stored),
    ).resolves.toBe(true);
  });

  it('tanımadığı biçimi reddeder', async () => {
    await expect(verifyPassword('x', 'duz-metin')).resolves.toBe(false);
  });
});
