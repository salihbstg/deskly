import { config } from 'zod'

// Zod'un hız için yaptığı `new Function` denemesi CSP ihlali üretir.
config({ jitless: true })

// Kullanım: import * as z from '@/lib/zod'. Böylece kullanılmayan kısımlar
// (ör. dil paketleri) paketten atılır.
export * from 'zod'
