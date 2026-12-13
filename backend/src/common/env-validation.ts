import {
  INSTALLATION_ID_PATTERN,
  STORAGE_ENV_PATTERN,
} from '../storage/cloudinary-storage.js';

export const MIN_JWT_SECRET_LENGTH = 32;

type Rule = [name: string, valid: (value: string) => boolean, expected: string];

const ADDRESS = '[^<>@\\s]+@[^<>@\\s]+';
/** `a@b.com` veya `Ad <a@b.com>`. */
const SENDER = new RegExp(`^(${ADDRESS}|[^<>]*<${ADDRESS}>)$`);

/** E-posta bağlantıları `${APP_URL}/yol#token=` biçiminde kurulur. */
const isAppUrl = (value: string) => {
  if (!/^https:\/\//i.test(value) || /[\s?#]|\/$/.test(value)) return false;
  if (!URL.canParse(value)) return false;
  const { username, password } = new URL(value);
  return !username && !password;
};

const filled = (value: string) => value.trim() !== '';

const RULES: Rule[] = [
  [
    'DATABASE_URL',
    (v) => /^postgres(ql)?:\/\//.test(v),
    'postgres:// ile başlamalı',
  ],
  [
    'JWT_SECRET',
    (v) => v.length >= MIN_JWT_SECRET_LENGTH,
    `en az ${MIN_JWT_SECRET_LENGTH} karakter olmalı`,
  ],
  ['EMAIL_TRANSPORT', (v) => v === 'resend', 'tam olarak "resend" olmalı'],
  ['RESEND_API_KEY', filled, 'tanımlı olmalı'],
  ['EMAIL_FROM', (v) => SENDER.test(v), 'a@b.com veya Ad <a@b.com> olmalı'],
  [
    'APP_URL',
    isAppUrl,
    'https:// ile başlamalı; sorgu, parça, kimlik bilgisi ve sondaki / içermemeli',
  ],
  [
    'STORAGE_ENV',
    (v) => STORAGE_ENV_PATTERN.test(v) && v !== 'development',
    'yalnızca a-z, 0-9 ve - içermeli, "development" olamaz',
  ],
  [
    'STORAGE_INSTALLATION_ID',
    (v) => INSTALLATION_ID_PATTERN.test(v.trim().toLowerCase()),
    'geçerli bir UUID olmalı',
  ],
  ['CLOUDINARY_CLOUD_NAME', filled, 'tanımlı olmalı'],
  ['CLOUDINARY_API_KEY', filled, 'tanımlı olmalı'],
  ['CLOUDINARY_API_SECRET', filled, 'tanımlı olmalı'],
];

/**
 * NODE_ENV=production iken geliştirme varsayılanlarına düşülmesini engeller;
 * diğer ortamlarda hiçbir şey yapmaz. Hata mesajı değer içermez.
 */
export function assertProductionEnv(
  env: Record<string, string | undefined>,
): void {
  const mode = env.NODE_ENV;
  if (mode !== 'production') {
    // "prod" gibi bir yazım hatası doğrulamayı sessizce atlatmasın.
    if (mode?.trim().toLowerCase().startsWith('prod')) {
      throw new Error('NODE_ENV tam olarak "production" olmalıdır.');
    }
    return;
  }
  const errors = RULES.filter(([name, valid]) => {
    const value = env[name];
    return !value || !valid(value);
  }).map(([name, , expected]) => `- ${name} ${expected}.`);
  if (errors.length) {
    throw new Error(
      `Production yapılandırması geçersiz:\n${errors.join('\n')}`,
    );
  }
}
