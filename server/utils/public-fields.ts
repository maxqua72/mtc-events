// server/utils/public-fields.ts
// Whitelist dei campi che le API pubbliche possono restituire.
// ASD ed eventi vengono salvati con campi liberi (il body del client), quindi
// non si può elencare cosa togliere: si elenca cosa è pubblico, il resto non esce.

export const PUBLIC_ASD_FIELDS = [
  '_id',
  'name',
  'slug',
  'theme_color',
  'logo_url',
  'icon_180_url',
  'icon_192_url',
  'icon_512_url',
  'has_members',
  'has_library'
] as const

export const PUBLIC_EVENT_FIELDS = [
  '_id',
  'title',
  'description',
  'category',
  'circuit',
  'is_published',
  // date e orari
  'start_date',
  'end_date',
  'start_time',
  'end_time',
  'registration_time',
  'program',
  // luogo
  'location',
  'address',
  'city',
  'province',
  'country',
  'link_map',
  'map_url',
  // contatti pubblicati dal manager per l'evento
  'contact_name',
  'contact_phone',
  'contact_email',
  // link e immagini
  'link_registration',
  'link_flyer',
  'registration_sections',
  'image_url',
  'resource_id'
] as const

const pick = <T extends Record<string, any>>(doc: T | null | undefined, fields: readonly string[]) => {
  if (!doc) return doc
  const out: Record<string, any> = {}
  for (const field of fields) {
    if (doc[field] !== undefined) out[field] = doc[field]
  }
  return out
}

export const toPublicAsd = (asd: Record<string, any> | null | undefined) => pick(asd, PUBLIC_ASD_FIELDS)
export const toPublicEvent = (event: Record<string, any> | null | undefined) => pick(event, PUBLIC_EVENT_FIELDS)
