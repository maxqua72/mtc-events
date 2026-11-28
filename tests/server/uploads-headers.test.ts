// tests/server/uploads-headers.test.ts
// Upload (tipo dai magic bytes, dimensione), file serviti, header di sicurezza, controllo Origin.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import {
  assertUploadSize,
  detectFileType,
  safeFilename,
  servingHeaders,
  validateUploadedFile
} from '../../server/utils/upload'
import { assertSameOrigin, contentSecurityPolicy, securityHeaders } from '../../server/utils/security-headers'
import * as upload from '../../server/utils/upload'
import * as validation from '../../server/utils/validation'
import { safeError } from '../../server/utils/safe-log'
import uploadHandler from '../../server/api/manager/[slug]/resources/index.post'

const bytes = (...parts: Array<number[] | string>) =>
  new Uint8Array(parts.flatMap(p => typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p))

const PNG = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 'resto')
const JPG = bytes([0xFF, 0xD8, 0xFF, 0xE0], 'resto')
const WEBP = bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')
const PDF = bytes('%PDF-1.7\n')
const HTML = bytes('<html><script>alert(1)</script>')
const SVG = bytes('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')

const statusOf = (fn: () => unknown) => {
  try { fn() } catch (e: any) { return e.statusCode }
  return 200
}

const saved = process.env.UPLOAD_MAX_MB
afterEach(() => {
  if (saved === undefined) delete process.env.UPLOAD_MAX_MB
  else process.env.UPLOAD_MAX_MB = saved
})

describe('tipo dei file dai magic bytes', () => {
  it('riconosce PNG, JPG, WEBP e PDF', () => {
    expect(detectFileType(PNG)?.mime).toBe('image/png')
    expect(detectFileType(JPG)?.mime).toBe('image/jpeg')
    expect(detectFileType(WEBP)?.mime).toBe('image/webp')
    expect(detectFileType(PDF)?.mime).toBe('application/pdf')
  })

  it('SVG: ammesso solo senza script, handler o link javascript', () => {
    const clean = bytes('<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>')
    expect(detectFileType(clean)?.mime).toBe('image/svg+xml')
    expect(detectFileType(bytes('<svg><script>alert(1)</script></svg>'))).toBeNull()
    expect(detectFileType(bytes('<svg><a href="javascript:alert(1)">x</a></svg>'))).toBeNull()
    expect(detectFileType(bytes('<svg><foreignObject><body/></foreignObject></svg>'))).toBeNull()
    expect(detectFileType(bytes('<html><svg></svg></html>'))).toBeNull()
  })

  it('rifiuta HTML, SVG con script e file vuoti, anche se chiamati .png', () => {
    expect(statusOf(() => validateUploadedFile(HTML))).toBe(415)
    expect(statusOf(() => validateUploadedFile(SVG))).toBe(415)
    expect(statusOf(() => validateUploadedFile(new Uint8Array()))).toBe(400)
    expect(statusOf(() => validateUploadedFile(bytes('RIFF', [0, 0, 0, 0], 'AVI ')))).toBe(415)
  })

  it('limite di dimensione (UPLOAD_MAX_MB, default 10)', () => {
    process.env.UPLOAD_MAX_MB = '0.001' // ~1 KB
    const big = new Uint8Array(2048); big.set(PNG)
    expect(statusOf(() => validateUploadedFile(big))).toBe(413)
    const tooLong = { node: { req: { headers: { 'content-length': String(10 * 1024 * 1024) } } } } as any
    expect(statusOf(() => assertUploadSize(tooLong))).toBe(413)
    delete process.env.UPLOAD_MAX_MB
    expect(statusOf(() => assertUploadSize(tooLong))).toBe(200)
  })

  it('nome file pulito con l\'estensione del tipo reale', () => {
    const png = detectFileType(PNG)!
    expect(safeFilename('../../etc/passwd', png)).toBe('passwd.png')
    expect(safeFilename('C:\\x\\logo "finto".html', png)).toBe('logo finto.png')
    expect(safeFilename('', png)).toBe('file.png')
  })
})

describe('file serviti', () => {
  it('tipi ammessi inline (immagini con CSP sandbox), gli altri solo in download', () => {
    expect(servingHeaders('image/png', 'logo.png')).toMatchObject({ 'Content-Type': 'image/png', 'Content-Disposition': 'inline; filename="logo.png"' })
    expect(servingHeaders('image/svg+xml', 'logo.svg')['Content-Security-Policy']).toContain('sandbox')
    expect(servingHeaders('application/pdf', 'bando.pdf')['Content-Disposition']).toMatch(/^inline/)
    expect(servingHeaders('application/pdf', 'bando.pdf')).not.toHaveProperty('Content-Security-Policy')
    expect(servingHeaders('text/html', 'x.html')).toEqual({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="x.html"' })
    expect(servingHeaders('text/html', 'a"b.html')['Content-Disposition']).toBe('attachment; filename="a_b.html"')
    expect(servingHeaders(undefined, undefined)['Content-Type']).toBe('application/octet-stream')
  })
})

describe('header di sicurezza', () => {
  it('nosniff, frame, referrer, permessi e CSP in sola segnalazione', () => {
    const h = securityHeaders()
    expect(h['X-Content-Type-Options']).toBe('nosniff')
    expect(h['X-Frame-Options']).toBe('SAMEORIGIN')
    expect(h['Content-Security-Policy-Report-Only']).toContain("frame-ancestors 'self'")
    expect(h).not.toHaveProperty('Content-Security-Policy')
    expect(h).not.toHaveProperty('Strict-Transport-Security')
    expect(securityHeaders({ production: true })['Strict-Transport-Security']).toBe('max-age=15552000')
  })

  it('CSP: Firebase e Google Docs ammessi, eval solo in sviluppo', () => {
    expect(contentSecurityPolicy()).toContain('https://*.googleapis.com')
    expect(contentSecurityPolicy()).toContain('https://docs.google.com')
    expect(contentSecurityPolicy()).not.toContain('unsafe-eval')
    expect(contentSecurityPolicy({ dev: true })).toContain('unsafe-eval')
  })
})

describe('controllo Origin sulle scritture', () => {
  const ev = (method: string, headers: Record<string, string>) => ({ method, node: { req: { headers } } }) as any

  it('stessa origine o PUBLIC_BASE_URL: ammessa', () => {
    expect(statusOf(() => assertSameOrigin(ev('POST', { host: 'localhost:3000', origin: 'http://localhost:3000' })))).toBe(200)
    // dietro un proxy che non inoltra Host vale l'indirizzo pubblico configurato
    expect(statusOf(() => assertSameOrigin(ev('PUT', { host: '127.0.0.1:3000', origin: 'https://eventi.esempio.it' }), 'https://eventi.esempio.it'))).toBe(200)
  })

  it('altro sito o origine "null": 403', () => {
    expect(statusOf(() => assertSameOrigin(ev('POST', { host: 'eventi.esempio.it', origin: 'https://attaccante.example' }), 'https://eventi.esempio.it'))).toBe(403)
    expect(statusOf(() => assertSameOrigin(ev('DELETE', { host: 'eventi.esempio.it', origin: 'null' })))).toBe(403)
    expect(statusOf(() => assertSameOrigin(ev('PATCH', { host: 'eventi.esempio.it', origin: 'https://eventi.esempio.it.attaccante.example' })))).toBe(403)
  })

  it('senza Origin (cron, curl) o in lettura: nessun controllo', () => {
    expect(statusOf(() => assertSameOrigin(ev('POST', { host: 'eventi.esempio.it' })))).toBe(200)
    expect(statusOf(() => assertSameOrigin(ev('GET', { host: 'eventi.esempio.it', origin: 'https://attaccante.example' })))).toBe(200)
  })
})

describe('POST /api/manager/{slug}/resources', () => {
  const asd = { _id: new ObjectId(), slug: 'circolo' }
  let parts: any[]
  const getDb = vi.fn(async () => ({}))

  beforeEach(() => {
    getDb.mockClear()
    for (const [name, fn] of Object.entries({ ...upload, ...validation })) vi.stubGlobal(name, fn)
    vi.stubGlobal('safeError', safeError)
    vi.stubGlobal('readMultipartFormData', async () => parts)
    vi.stubGlobal('getDb', getDb)
  })

  const ev = () => ({ path: '/x', context: { params: { slug: asd.slug }, authAsd: asd }, node: { req: { headers: {} } } }) as any

  it('HTML rinominato in .png: 415, il DB non viene nemmeno aperto', async () => {
    parts = [{ name: 'file', filename: 'logo.png', type: 'image/png', data: Buffer.from(HTML) }]
    let status = 200
    try { await (uploadHandler as any)(ev()) } catch (e: any) { status = e.statusCode }
    expect(status).toBe(415)
    expect(getDb).not.toHaveBeenCalled()
  })
})
