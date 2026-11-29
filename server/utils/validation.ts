// server/utils/validation.ts
// Validazione degli input delle API di scrittura (1.2.0, intervento input-validation).
// Regole: si salvano solo i campi elencati negli schemi (i campi sconosciuti vengono scartati),
// gli ID arrivano come stringhe di 24 caratteri esadecimali, ogni query per ID filtra per ASD.
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import { createError, getRouterParam, readBody, type H3Event } from 'h3'

// --- Errori ---

const zodMessage = (error: z.ZodError) => {
  const issues = error.issues.slice(0, 5).map((issue) => {
    const path = issue.path.join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
  return `Dati non validi. ${issues.join('; ')}`
}

/** Legge il body e lo valida: 400 con l'elenco dei campi sbagliati. Restituisce solo i campi dello schema. */
export const validateBody = async <T extends z.ZodType>(event: H3Event, schema: T): Promise<z.infer<T>> => {
  const body = await readBody(event).catch(() => {
    throw createError({ statusCode: 400, statusMessage: 'Body non valido.' })
  })
  return validateData(body ?? {}, schema)
}

export const validateData = <T extends z.ZodType>(data: unknown, schema: T): z.infer<T> => {
  const result = schema.safeParse(data)
  if (!result.success) {
    throw createError({ statusCode: 400, statusMessage: 'Dati non validi.', message: zodMessage(result.error), data: { issues: result.error.issues.map(i => ({ path: i.path.join('.'), message: i.message })) } })
  }
  return result.data
}

// --- ID ---

const OBJECT_ID = /^[0-9a-fA-F]{24}$/

/** ObjectId da una stringa di 24 caratteri esadecimali, altrimenti 400 */
export const toObjectId = (value: unknown, label = 'ID'): ObjectId => {
  if (value instanceof ObjectId) return value
  if (typeof value === 'string' && OBJECT_ID.test(value)) return new ObjectId(value)
  throw createError({ statusCode: 400, statusMessage: `${label} non valido.` })
}

/** ObjectId dal parametro di rotta (`id` di default), altrimenti 400 */
export const routeObjectId = (event: H3Event, name = 'id', label = 'ID') =>
  toObjectId(getRouterParam(event, name), label)

/**
 * ASD dello slug della rotta, già caricata dal middleware di autorizzazione
 * (`event.context.authAsd`). 404 se non esiste (succede solo all'admin con uno slug sbagliato).
 */
export const getManagedAsd = async (event: H3Event) => {
  if (event.context.authAsd) return event.context.authAsd
  const slug = getRouterParam(event, 'slug')
  const asd = typeof slug === 'string' && slug
    ? await (await getDb()).collection('associations').findOne({ slug })
    : null
  if (!asd) throw createError({ statusCode: 404, statusMessage: 'ASD non trovata.' })
  return asd
}

/**
 * Filtro su `association_id` dell'ASD. Alcuni documenti storici (generatori) hanno
 * l'ID salvato come stringa: si accettano entrambe le forme.
 */
export const asdIdFilter = (asd: { _id: any }) => ({ $in: [asd._id, String(asd._id)] })

// --- Tipi di campo ---

/** Testo facoltativo: stringa, vuoto o null (i documenti storici hanno spesso null) */
export const optText = (max = 500) => z.string().trim().max(max).nullable().optional()

/** Data `YYYY-MM-DD` (o ISO completa), vuota o null */
export const optDate = z.union([
  z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/, 'data non valida'),
  z.literal(''),
  z.null()
]).optional()

/** Ora `HH:MM`, vuota o null */
export const optTime = z.union([z.string().regex(/^\d{1,2}:\d{2}(:\d{2})?$/, 'ora non valida'), z.literal(''), z.null()]).optional()

/**
 * Link: http(s), mailto, tel, percorsi relativi (`/api/assets/...`) o indirizzi senza schema
 * (`www.esempio.it`). Vietati gli altri schemi (`javascript:`, `data:`...), pericolosi negli href.
 */
export const isSafeLink = (value: string) => {
  const scheme = value.trim().match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase()
  return !scheme || ['http', 'https', 'mailto', 'tel'].includes(scheme)
}
export const optLink = z.string().trim().max(2000).refine(isSafeLink, 'link non ammesso').nullable().optional()

/** ID facoltativo (stringa di 24 caratteri esadecimali), vuoto o null */
export const optObjectIdString = z.union([z.string().regex(OBJECT_ID, 'ID non valido'), z.literal(''), z.null()]).optional()

export const objectIdString = z.string().regex(OBJECT_ID, 'ID non valido')

export const emailField = z.string().trim().toLowerCase().max(254).email('email non valida')

// --- Schemi ---

const programItem = z.object({
  date: optDate,
  start_time: optTime,
  end_time: optTime,
  description: optText(1000)
})

const registrationSection = z.object({
  name: z.string().trim().max(200),
  link: optLink
})

/** Campi di un evento modificabili da manager (form EventEditor) */
export const eventSchema = z.object({
  title: z.string().trim().min(1, 'obbligatorio').max(200),
  description: optText(10000),
  category: optText(50),
  circuit: optText(50),
  is_published: z.boolean().optional(),
  start_date: optDate,
  end_date: optDate,
  start_time: optTime,
  end_time: optTime,
  registration_time: optDate,
  program: z.array(programItem).max(200).nullable().optional(),
  location: optText(200),
  address: optText(300),
  city: optText(100),
  province: optText(10),
  country: optText(100),
  link_map: optLink,
  map_url: optLink,
  contact_name: optText(200),
  contact_phone: optText(50),
  contact_email: optText(254),
  link_registration: optLink,
  link_flyer: optLink,
  registration_sections: z.array(registrationSection).max(50).nullable().optional(),
  image_url: optLink,
  resource_id: optObjectIdString
})

/** Ricorrenza di un generatore. `last_rolling_date` la gestisce solo il server. */
export const recurrenceSchema = z.object({
  days_of_week: z.array(z.number().int().min(1).max(7)).max(7).default([]),
  rolling_days: z.coerce.number().int().min(0).max(366).optional(),
  rolling_trigger_days: z.coerce.number().int().min(0).max(366).optional(),
  direct_publish: z.boolean().optional()
})

export const generatorSchema = eventSchema.extend({
  recurrence: recurrenceSchema.optional()
})

/** Socio (MembershipModal). `_id` presente = modifica. */
export const membershipSchema = z.object({
  _id: optObjectIdString,
  name: z.string().trim().min(1, 'obbligatorio').max(100),
  surname: z.string().trim().min(1, 'obbligatorio').max(100),
  email: emailField,
  member_code: optText(50),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'data non valida'),
  expiry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'data non valida'),
  status: z.string().trim().min(1).max(30).optional()
})

const slug = z.string().trim().toLowerCase().max(60)
  .transform(s => s.replace(/\s+/g, '-'))
  .pipe(z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, 'solo lettere minuscole, numeri, trattini e underscore'))
const color = z.string().trim().regex(/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,30})$/, 'colore non valido')

/** ASD (AsdModal). In modifica tutti i campi sono facoltativi. */
export const asdCreateSchema = z.object({
  name: z.string().trim().min(1, 'obbligatorio').max(200),
  slug,
  theme_color: z.union([color, z.literal(''), z.null()]).optional(),
  logo_url: optLink,
  icon_180_url: optLink,
  icon_192_url: optLink,
  icon_512_url: optLink,
  has_members: z.boolean().optional(),
  has_library: z.boolean().optional()
})
export const asdUpdateSchema = asdCreateSchema.partial()

export const managerCreateSchema = z.object({
  email: emailField,
  name: optText(100),
  surname: optText(100)
})

export const managerUpdateSchema = z.object({
  oldEmail: emailField,
  newEmail: emailField,
  name: z.string().trim().min(1, 'obbligatorio').max(100),
  surname: optText(100)
})

export const emailOnlySchema = z.object({ email: emailField, force_queue: z.boolean().optional() })

export const legalSyncSchema = z.object({
  type: z.enum(['terms', 'privacy', 'cookies']),
  version: z.string().trim().regex(/^\d+(\.\d+){0,3}$/, 'versione non valida (es. 1.0)')
})

/** Rimuove le chiavi undefined (per $set parziali) */
export const definedOnly = <T extends Record<string, any>>(obj: T) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>

export const publishBatchSchema = z.object({ eventIds: z.array(objectIdString).min(1, 'nessun evento').max(500) })

export const rollingSchema = z.object({ target_date: optDate })

export const resourceRenameSchema = z.object({ name: z.string().trim().min(1, 'obbligatorio').max(200) })

/** Token di registrazione FCM del dispositivo */
export const fcmTokenSchema = z.object({ token: z.string().trim().min(10).max(4096) })

/** Notifica di prova a un socio (pagina soci del manager) */
export const testPushSchema = z.object({
  membership_id: objectIdString,
  title: z.string().trim().max(100).optional(),
  body: z.string().trim().min(1, 'obbligatorio').max(500)
})

/** Pagina di stato: task da lanciare a mano */
export const runCronSchema = z.object({ task: z.enum(['generators/rolling', 'email/flush']) })

/** Pagina di stato: email di prova (di default all'admin stesso) */
export const testEmailSchema = z.object({ email: emailField.optional() })
