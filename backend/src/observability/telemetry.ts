import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import type { DynamicModule } from '@nestjs/common';
import type { NestApplicationOptions } from '@nestjs/common';

export interface Telemetry {
  imports: DynamicModule[];
  instrument: NestApplicationOptions['instrument'];
}

/**
 * ConfigModule henüz yüklenmeden karar verildiği için .env burada okunur;
 * process.env değiştirilmez ve ortam değişkenleri önceliklidir.
 */
export function telemetryEnv(): Record<string, string | undefined> {
  let file: Record<string, string | undefined> = {};
  try {
    file = parseEnv(readFileSync('.env', 'utf8'));
  } catch {
    // .env yoksa yalnızca ortam değişkenleri geçerlidir.
  }
  return { ...file, ...process.env };
}

/**
 * Telemetri yalnızca OBSERVE_ENABLED=true ise yüklenir; aksi halde paket içe
 * bile aktarılmaz. Gönderilenler OPERATIONS.md'de listelidir.
 */
export async function loadTelemetry(
  env: Record<string, string | undefined>,
): Promise<Telemetry> {
  if (env.OBSERVE_ENABLED !== 'true') {
    return { imports: [], instrument: undefined };
  }
  const appKey = env.OBSERVE_APP_KEY;
  const appSecret = env.OBSERVE_APP_SECRET;
  const missing = (v?: string) => !v || v.startsWith('YOUR_');
  if (missing(appKey) || missing(appSecret)) {
    throw new Error(
      'OBSERVE_ENABLED=true için OBSERVE_APP_KEY ve OBSERVE_APP_SECRET gerekir.',
    );
  }

  const { createObserveModule } = await import('@nestjs/observe');
  const { ObserveModule, ObserveInstrument } = createObserveModule({
    // Hata yığınlarıyla kaynak kodu parçaları gönderilmez.
    sourceContext: false,
  });
  return {
    imports: [
      ObserveModule.forRoot({
        appKey,
        appSecret,
        serviceId: 'backend',
        // Loglar, istek gövdesi/başlıkları, SQL ve giden HTTP adresleri
        // (imzalı Cloudinary URL'leri) gönderilmez.
        forwardLogs: false,
        outgoing: false,
        http: { capture: false },
      }),
    ],
    instrument: ObserveInstrument,
  };
}
