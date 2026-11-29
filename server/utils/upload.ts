// server/utils/upload.ts
// File caricati dai manager (logo, icone, immagini degli eventi, risorse PDF).
// Il tipo si riconosce dal contenuto del file, non dall'estensione né dal Content-Type
// dichiarato dal client: un file HTML rinominato in .png non passa.
// SVG ammesso (i loghi spesso lo sono) ma senza script, e servito sempre con CSP sandbox.
import { createError, getHeader, type H3Event } from 'h3'

export interface AllowedType { mime: string, ext: string, image: boolean }

export const ALLOWED_UPLOAD_TYPES: AllowedType[] = [
  { mime: 'image/png', ext: 'png', image: true },
  { mime: 'image/jpeg', ext: 'jpg', image: true },
  { mime: 'image/webp', ext: 'webp', image: true },
  { mime: 'image/svg+xml', ext: 'svg', image: true },
  { mime: 'application/pdf', ext: 'pdf', image: false }
]

// \s in JavaScript comprende anche il BOM iniziale
const SVG_START = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i
// Script, handler di eventi (onload=...), link javascript:, oggetti esterni
const SVG_DANGEROUS = /<script|\son[a-z]+\s*=|javascript:|<foreignObject|<iframe|<embed|<object/i

/** true se il contenuto è un SVG testuale senza parti attive */
export const isSafeSvg = (data: Uint8Array) => {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(data.subarray(0, 512 * 1024))
  return SVG_START.test(text) && !SVG_DANGEROUS.test(text)
}

const startsWith = (data: Uint8Array, bytes: number[], offset = 0) =>
  data.length >= offset + bytes.length && bytes.every((b, i) => data[offset + i] === b)

const ascii = (s: string) => [...s].map(c => c.charCodeAt(0))

/** Tipo riconosciuto dai primi byte (magic bytes), null se non ammesso */
export const detectFileType = (data: Uint8Array): AllowedType | null => {
  const byMime = (mime: string) => ALLOWED_UPLOAD_TYPES.find(t => t.mime === mime)!
  if (startsWith(data, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return byMime('image/png')
  if (startsWith(data, [0xFF, 0xD8, 0xFF])) return byMime('image/jpeg')
  if (startsWith(data, ascii('RIFF')) && startsWith(data, ascii('WEBP'), 8)) return byMime('image/webp')
  if (startsWith(data, ascii('%PDF-'))) return byMime('application/pdf')
  if (data.length <= 512 * 1024 && isSafeSvg(data)) return byMime('image/svg+xml')
  return null
}

/** Limite per file: `UPLOAD_MAX_MB` (default 10 MB) */
export const maxUploadBytes = () => {
  const mb = Number.parseFloat(process.env.UPLOAD_MAX_MB || '')
  return Math.round((Number.isFinite(mb) && mb > 0 ? mb : 10) * 1024 * 1024)
}

/** Rifiuta subito (413) un body più grande del limite, prima di leggerlo in memoria */
export const assertUploadSize = (event: H3Event) => {
  const length = Number(getHeader(event, 'content-length') || 0)
  // Margine per i campi del form e i separatori multipart
  if (length > maxUploadBytes() + 64 * 1024) {
    throw createError({ statusCode: 413, statusMessage: `File troppo grande (massimo ${Math.round(maxUploadBytes() / 1048576)} MB).` })
  }
}

/** Controlla il file caricato: tipo ammesso e dimensione. Restituisce il tipo riconosciuto. */
export const validateUploadedFile = (data: Uint8Array | undefined | null): AllowedType => {
  if (!data || data.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'File vuoto.' })
  }
  if (data.length > maxUploadBytes()) {
    throw createError({ statusCode: 413, statusMessage: `File troppo grande (massimo ${Math.round(maxUploadBytes() / 1048576)} MB).` })
  }
  const type = detectFileType(data)
  if (!type) {
    throw createError({ statusCode: 415, statusMessage: 'Tipo di file non ammesso: solo PNG, JPG, WEBP, SVG (senza script) o PDF.' })
  }
  return type
}

/** Nome file pulito (niente percorsi o caratteri di controllo), con l'estensione del tipo reale */
export const safeFilename = (name: unknown, type: AllowedType) => {
  const base = String(name ?? '')
    .split(/[\\/]/).pop()!
    // eslint-disable-next-line no-control-regex -- toglie i caratteri di controllo dal nome del file
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/\.[^.]*$/, '')
    .trim()
    .slice(0, 100) || 'file'
  return `${base}.${type.ext}`
}

/** Content-Type e disposizione con cui servire un file salvato (anche quelli caricati prima della 1.2.0) */
export const servingHeaders = (storedContentType: unknown, filename: unknown) => {
  const allowed = ALLOWED_UPLOAD_TYPES.find(t => t.mime === String(storedContentType || '').toLowerCase())
  const name = String(filename || 'file').replace(/[^\w.\- ]/g, '_').slice(0, 100)
  if (allowed) {
    return {
      'Content-Type': allowed.mime,
      'Content-Disposition': `inline; filename="${name}"`,
      // Immagini (SVG compreso): nessuno script, anche aprendo il file direttamente.
      // Non sui PDF: Chrome non mostra i PDF in un contesto sandbox.
      ...(allowed.image ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" } : {})
    }
  }
  // Tipo non ammesso (file storici: HTML, GIF...): solo download, mai interpretato dal browser
  return { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"` }
}
