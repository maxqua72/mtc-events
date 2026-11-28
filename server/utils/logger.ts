// server/utils/logger.ts
// Log del server con livello configurabile (1.2.0): LOG_LEVEL = debug | info | warn | error.
// Default: info in produzione, debug in sviluppo. Le regole su cosa NON scrivere nei log
// (email, token, sessioni, segreti) restano quelle di docs/log.md: errori sempre con safeError.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const
type Level = keyof typeof LEVELS

export const currentLogLevel = (): Level => {
  const configured = String(process.env.LOG_LEVEL || '').toLowerCase() as Level
  if (configured in LEVELS) return configured
  return process.env.NODE_ENV === 'production' ? 'info' : 'debug'
}

const enabled = (level: Level) => LEVELS[level] >= LEVELS[currentLogLevel()]

export const log = {
  debug: (...args: unknown[]) => { if (enabled('debug')) console.log(...args) },
  info: (...args: unknown[]) => { if (enabled('info')) console.log(...args) },
  warn: (...args: unknown[]) => { if (enabled('warn')) console.warn(...args) },
  error: (...args: unknown[]) => { if (enabled('error')) console.error(...args) }
}
