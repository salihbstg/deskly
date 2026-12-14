// Windows'ta "c:\" ile başlayan çalışma dizininde Vitest iki kez yüklenip hiçbir
// testi çalıştıramıyor. Gerçek büyük/küçük harfli yoldan başlatılır.
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'

const root = realpathSync.native(join(import.meta.dirname, '..'))
const { status } = spawnSync(
  process.execPath,
  [join(root, 'node_modules/vitest/vitest.mjs'), ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit' },
)
process.exit(status ?? 1)
