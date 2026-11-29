// tests/server/system-status.test.ts
// Pagina di stato dell'admin (1.2.0): registro dei cron, controlli di configurazione
// senza valori, livelli del logger.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeDb } from '../helpers/fake-db'
import { safeError } from '../../server/utils/safe-log'
import { cronStatus, runRecordedTask, summarizeTaskResult } from '../../server/utils/cron-runs'
import { configChecks } from '../../server/utils/system-status'
import { currentLogLevel, log } from '../../server/utils/logger'

describe('registro dei cron', () => {
  let db: ReturnType<typeof createFakeDb>
  beforeEach(() => {
    db = createFakeDb({ cron_runs: [] })
    vi.stubGlobal('safeError', safeError)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('registra un\'esecuzione riuscita con il riepilogo', async () => {
    vi.stubGlobal('runTask', async () => ({ result: { total_created: 3, result: 'ok' } }))
    await runRecordedTask('generators/rolling', 'cron', db)
    const [run] = db.data.cron_runs
    expect(run).toMatchObject({ task: 'generators/rolling', trigger: 'cron', ok: true, summary: '3 eventi creati — ok' })
    expect(run.duration_ms).toBeGreaterThanOrEqual(0)
  })

  it('registra l\'errore ripulito e lo rilancia', async () => {
    vi.stubGlobal('runTask', async () => { throw new Error('fallito per mario@example.org') })
    await expect(runRecordedTask('email/flush', 'admin', db)).rejects.toThrow('fallito')
    expect(db.data.cron_runs[0]).toMatchObject({ ok: false, trigger: 'admin', error: 'Error fallito per ***@example.org' })
  })

  it('rifiuta i task sconosciuti senza eseguirli', async () => {
    const runTask = vi.fn()
    vi.stubGlobal('runTask', runTask)
    await expect(runRecordedTask('db/drop', 'admin', db)).rejects.toMatchObject({ statusCode: 400 })
    expect(runTask).not.toHaveBeenCalled()
  })

  it('stato: ultima esecuzione, ultima riuscita e ritardo', async () => {
    const now = new Date('2026-11-28T12:00:00Z')
    const h = (hours: number) => new Date(now.getTime() - hours * 3600e3)
    db.data.cron_runs.push(
      { task: 'generators/rolling', ok: true, trigger: 'cron', started_at: h(30), summary: 'vecchio' },
      { task: 'generators/rolling', ok: true, trigger: 'cron', started_at: h(5), summary: 'recente' },
      { task: 'generators/rolling', ok: false, trigger: 'cron', started_at: h(1), error: 'boom' }
    )
    const status = await cronStatus(db, now)
    const rolling = status.find(s => s.task === 'generators/rolling')
    expect(rolling.last).toMatchObject({ ok: false, error: 'boom' })
    expect(rolling.last_ok_at).toEqual(h(5))
    expect(rolling.late).toBe(false) // riuscito 5 ore fa, atteso ogni 26
    const flush = status.find(s => s.task === 'email/flush')
    expect(flush).toMatchObject({ last: null, last_ok_at: null, late: true }) // mai eseguito
  })

  it('riepilogo della coda email', () => {
    expect(summarizeTaskResult('email/flush', { result: { sent: 2, processed: 3 } })).toBe('2 email inviate su 3 elaborate')
    expect(summarizeTaskResult('email/flush', { result: { status: 'daily_limit_reached' } })).toBe('Quota giornaliera raggiunta')
  })
})

describe('controlli di configurazione', () => {
  const prod = {
    NODE_ENV: 'production',
    PUBLIC_BASE_URL: 'https://eventi.example.org',
    CRON_SECRET: 's'.repeat(40),
    ENCRYPTION_KEY: 'k'.repeat(32),
    NUXT_SESSION_PASSWORD: 'p'.repeat(40),
    RESEND_API_KEY: 're_segreto_di_prova',
    FIREBASE_SERVICE_ACCOUNT: '{"private_key":"x"}',
    TRUST_PROXY_HOPS: '1'
  }

  it('configurazione completa: tutto ok e nessun valore nella risposta', () => {
    const checks = configChecks(prod)
    expect(checks.every(c => c.level === 'ok')).toBe(true)
    const text = JSON.stringify(checks)
    for (const value of Object.values(prod).filter(v => v.length > 5)) expect(text).not.toContain(value)
  })

  it('in produzione segnala ciò che manca o non va', () => {
    const checks = configChecks({ ...prod, PUBLIC_BASE_URL: 'non-un-url', CRON_SECRET: 'corto', TRUST_PROXY_HOPS: '' , FIREBASE_SERVICE_ACCOUNT: '' })
    const level = (key: string) => checks.find(c => c.key === key)?.level
    expect(level('PUBLIC_BASE_URL')).toBe('error')
    expect(level('CRON_SECRET')).toBe('error')
    expect(level('TRUST_PROXY_HOPS')).toBe('warning')
    expect(level('FIREBASE_SERVICE_ACCOUNT')).toBe('warning')
  })

  it('senza NODE_ENV nell\'ambiente vale quella del processo (nella build: production)', () => {
    const saved = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      const { NODE_ENV: _omit, ...withoutNodeEnv } = prod
      const checks = configChecks({ ...withoutNodeEnv, PUBLIC_BASE_URL: '' })
      expect(checks.find(c => c.key === 'PUBLIC_BASE_URL')?.level).toBe('error')
    } finally {
      process.env.NODE_ENV = saved
    }
  })

  it('in sviluppo PUBLIC_BASE_URL e TRUST_PROXY_HOPS possono mancare', () => {
    const checks = configChecks({ ...prod, NODE_ENV: 'development', PUBLIC_BASE_URL: '', TRUST_PROXY_HOPS: '' })
    expect(checks.find(c => c.key === 'PUBLIC_BASE_URL')?.level).toBe('ok')
    expect(checks.find(c => c.key === 'TRUST_PROXY_HOPS')?.level).toBe('ok')
  })
})

describe('logger', () => {
  const env = { ...process.env }
  afterEach(() => {
    for (const key of ['LOG_LEVEL', 'NODE_ENV']) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
    vi.restoreAllMocks()
  })

  it('default: info in produzione, debug in sviluppo; LOG_LEVEL vince', () => {
    process.env.LOG_LEVEL = ''
    process.env.NODE_ENV = 'production'
    expect(currentLogLevel()).toBe('info')
    process.env.NODE_ENV = 'development'
    expect(currentLogLevel()).toBe('debug')
    process.env.LOG_LEVEL = 'WARN'
    expect(currentLogLevel()).toBe('warn')
    process.env.LOG_LEVEL = 'sconosciuto'
    expect(currentLogLevel()).toBe('debug')
  })

  it('sotto il livello configurato non scrive nulla', () => {
    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    process.env.LOG_LEVEL = 'warn'
    log.debug('d')
    log.info('i')
    log.error('e')
    expect(out).not.toHaveBeenCalled()
    expect(err).toHaveBeenCalledWith('e')
  })
})
