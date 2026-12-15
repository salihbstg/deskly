// Sıra önemli: Edge ve Opera kimliğinde Chrome, Chrome'da Safari de geçer.
const BROWSERS: [RegExp, string][] = [
  [/Edg/, 'Edge'],
  [/OPR/, 'Opera'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Safari/, 'Safari'],
]
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad/, 'iOS'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
]

/** Tarayıcı kimliğinden kısa cihaz adı; yalnızca gösterim içindir. */
export function describeDevice(userAgent: string | null) {
  const find = (rules: [RegExp, string][]) =>
    rules.find(([pattern]) => pattern.test(userAgent ?? ''))?.[1]
  return (
    [find(BROWSERS), find(SYSTEMS)].filter(Boolean).join(' · ') ||
    'Bilinmeyen cihaz'
  )
}
