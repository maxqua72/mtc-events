// tests/server/log-hygiene.test.ts
// Nei log niente token, email, sessioni o segreti (regola del progetto).
// 1. La utility server/utils/safe-log.ts ripulisce i messaggi d'errore.
// 2. Una scansione dei sorgenti blocca i console.* che stampano variabili sensibili.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { redactSensitive, safeError } from '../../server/utils/safe-log'

const ROOT = join(__dirname, '..', '..')

describe('redactSensitive / safeError', () => {
  it('toglie le credenziali dagli URI', () => {
    expect(redactSensitive('connect mongodb://admin:S3greta@db.example:27017/x failed'))
      .toBe('connect mongodb://***@db.example:27017/x failed')
  })

  it('toglie Bearer, chiavi private ed email (resta il dominio)', () => {
    expect(redactSensitive('Authorization: Bearer abc.def-123')).toBe('Authorization: Bearer ***')
    expect(redactSensitive('k=-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----')).toBe('k=[chiave privata]')
    expect(redactSensitive('invio a mario.rossi@example.org fallito')).toBe('invio a ***@example.org fallito')
  })

  it('toglie le sequenze lunghe da token, lascia ObjectId e percorsi', () => {
    const fcm = 'dGVzdDpBUEE5MWJIX2Zha2VfdG9rZW5fZGlfdGVzdA_1234567890'
    expect(redactSensitive(`token ${fcm} non valido`)).toBe('token [redatto] non valido')
    expect(redactSensitive('socio 65a1b2c3d4e5f60718293a4b')).toBe('socio 65a1b2c3d4e5f60718293a4b')
    expect(redactSensitive('file C:/progetto/public/legal/privacy.pdf')).toBe('file C:/progetto/public/legal/privacy.pdf')
  })

  it('safeError: nome, codice e messaggio ripulito, mai l\'oggetto intero', () => {
    const err = Object.assign(new Error('auth failed for mongodb://u:p@h'), { code: 18, request: { headers: { cookie: 'nuxt-session=xyz' } } })
    const out = safeError(err)
    expect(out).toBe('Error [18] auth failed for mongodb://***@h')
    expect(out).not.toContain('nuxt-session')
    expect(safeError('testo con a@b.it')).toBe('testo con ***@b.it')
    expect(safeError(undefined)).toBe('')
  })
})

// --- Scansione dei sorgenti ---

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : walk(path)
  return /\.(ts|js|mjs|vue)$/.test(name) ? [path] : []
})

/** Argomenti di ogni console.*(…), debugLog(…) e log.*(…) con il numero di riga; i commenti a blocco sono ignorati */
const consoleCalls = (raw: string) => {
  const source = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
  const calls: Array<{ line: number, args: string }> = []
  // console.* ovunque, debugLog (client) e log.* (server, logger con LOG_LEVEL)
  const re = /(?:console\.(?:log|info|warn|error|debug)|\bdebugLog|\blog\.(?:debug|info|warn|error))\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source))) {
    let depth = 1
    let i = re.lastIndex
    let quote: string | null = null
    for (; i < source.length && depth > 0; i++) {
      const c = source[i]
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = null
      } else if (c === '"' || c === '\'' || c === '`') quote = c
      else if (c === '(') depth++
      else if (c === ')') depth--
    }
    const lineStart = source.lastIndexOf('\n', m.index) + 1
    // salta le righe commentate
    if (/^\s*(\/\/|\*)/.test(source.slice(lineStart, m.index))) continue
    calls.push({ line: source.slice(0, m.index).split('\n').length, args: source.slice(re.lastIndex, i - 1) })
  }
  return calls
}

/** Toglie il testo fisso delle stringhe; restano il codice e le espressioni ${…} dei template */
const codeOnly = (args: string) => args
  .replace(/'(?:\\.|[^'\\])*'/g, '\'\'')
  .replace(/"(?:\\.|[^"\\])*"/g, '""')
  .replace(/`(?:\\.|\$\{[^}]*\}|[^`\\])*`/g, (t) => (t.match(/\$\{[^}]*\}/g) || []).join(' '))

// Nomi che indicano dati sensibili, più gli oggetti interi di sessione/utente (`x.auth`, `identities`, `dataToSave`).
// La scansione guarda i nomi: un oggetto sensibile con un nome innocuo va comunque evitato a mano.
const SENSITIVE = /(email|token|password|passwd|salt|secret|credential|cookie|session|payload|newAuth|managerEntry|identities|dataToSave(?!\.followedAsds)|\.auth\s*($|[,)]))/i
const RAW_ERROR = /(^|,)\s*(e|err|error)\s*$/

describe('nessun dato sensibile nei console.*', () => {
  it('lo scanner riconosce i log sbagliati e ignora testo fisso e commenti', () => {
    const src = [
      'console.log("Email inviata", count)',
      'console.log(`per ${user.email}`)',
      '/* console.log(token) */',
      '// console.log(token)',
      'console.error(\'fallito:\', err)',
      'debugLog(\'stato:\', this.auth)',
      'console.log(`sessione: ${this.auth ? 1 : 0}`, this.auth.updatedAt)'
    ].join('\n')
    const calls = consoleCalls(src).map(c => ({ line: c.line, code: codeOnly(c.args) }))
    expect(calls.filter(c => SENSITIVE.test(c.code)).map(c => c.line)).toEqual([2, 6])
    expect(calls.filter(c => RAW_ERROR.test(c.code)).map(c => c.line)).toEqual([5])
  })

  const files = [...walk(join(ROOT, 'server')), ...walk(join(ROOT, 'app'))]

  it('i sorgenti vengono trovati', () => {
    expect(files.length).toBeGreaterThan(50)
  })

  it('nessun log stampa email, token, sessioni o segreti', () => {
    const offending: string[] = []
    for (const file of files) {
      for (const { line, args } of consoleCalls(readFileSync(file, 'utf8'))) {
        const code = codeOnly(args)
        if (SENSITIVE.test(code)) offending.push(`${relative(ROOT, file)}:${line} → ${code.trim()}`)
      }
    }
    expect(offending).toEqual([])
  })

  it('sul server gli errori passano da safeError, mai l\'oggetto intero', () => {
    const offending: string[] = []
    for (const file of walk(join(ROOT, 'server'))) {
      for (const { line, args } of consoleCalls(readFileSync(file, 'utf8'))) {
        if (RAW_ERROR.test(codeOnly(args))) offending.push(`${relative(ROOT, file)}:${line}`)
      }
    }
    expect(offending).toEqual([])
  })
})
