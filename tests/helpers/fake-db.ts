// tests/helpers/fake-db.ts
// Database in memoria minimo per i test degli helper e degli handler.
// Filtri supportati: uguaglianza, `$in`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$exists`, `$or`, chiavi annidate con il punto ("metadata.x").
// Scritture: insertOne, insertMany, createIndex (finto), updateOne/updateMany ($set, $unset, $setOnInsert, $addToSet, $pull, $push con $each/$slice, upsert), countDocuments,
// findOneAndUpdate (con sort; restituisce il documento aggiornato), deleteOne.
// Gli ObjectId sono confrontati come stringhe esadecimali.
import { ObjectId } from 'mongodb'

type Doc = Record<string, any>

const norm = (v: any) => (v && typeof v === 'object' && typeof v.toHexString === 'function') ? v.toHexString() : v
const same = (a: any, b: any) => norm(a) === norm(b)

const getPath = (doc: Doc, path: string) => path.split('.').reduce((v: any, k) => (v == null ? undefined : v[k]), doc)
const setPath = (doc: Doc, path: string, value: any) => {
  const keys = path.split('.')
  let cur = doc
  for (const k of keys.slice(0, -1)) cur = (cur[k] ??= {})
  cur[keys[keys.length - 1]] = value
}

const isOperatorObject = (v: any) => v && typeof v === 'object' && !(v instanceof ObjectId) && !(v instanceof Date)
  && !Array.isArray(v) && Object.keys(v).some(k => k.startsWith('$'))

const matchValue = (actual: any, cond: any): boolean => {
  if (isOperatorObject(cond)) {
    return Object.entries(cond).every(([op, arg]: [string, any]) => {
      if (op === '$in') return arg.some((x: any) => same(actual, x))
      if (op === '$ne') return arg === null ? actual !== null && actual !== undefined : !same(actual, arg)
      if (op === '$gt') return actual > arg
      if (op === '$gte') return actual >= arg
      if (op === '$lt') return actual < arg
      if (op === '$lte') return actual <= arg
      if (op === '$exists') return (actual !== undefined) === Boolean(arg)
      throw new Error(`fake-db: operatore ${op} non supportato`)
    })
  }
  // come MongoDB: { campo: null } trova anche i documenti senza il campo
  if (cond === null) return actual === null || actual === undefined
  return same(actual, cond)
}

export const matches = (doc: Doc, filter: Doc): boolean =>
  Object.entries(filter).every(([key, value]) => key === '$or'
    ? (value as Doc[]).some(sub => matches(doc, sub))
    : matchValue(getPath(doc, key), value))

export const createFakeDb = (data: Record<string, Doc[]>) => {
  const col = (name: string) => (data[name] ??= [])
  const applyUpdate = (doc: Doc, update: Doc, inserting: boolean) => {
    for (const [k, v] of Object.entries(update.$set || {})) setPath(doc, k, v)
    for (const k of Object.keys(update.$unset || {})) {
      const keys = k.split('.'); const parent = keys.slice(0, -1).reduce((v: any, key) => v?.[key], doc)
      if (parent) delete parent[keys[keys.length - 1]]
    }
    for (const [k, v] of Object.entries(update.$pull || {})) {
      const list = getPath(doc, k)
      if (!Array.isArray(list)) continue
      const drop = (x: any) => (v && typeof v === 'object' && Array.isArray((v as any).$in)) ? (v as any).$in.some((y: any) => same(x, y)) : same(x, v)
      setPath(doc, k, list.filter(x => !drop(x)))
    }
    for (const [k, v] of Object.entries(update.$push || {})) {
      const list = [...(getPath(doc, k) ?? [])]
      const each = (v && typeof v === 'object' && Array.isArray((v as any).$each)) ? (v as any).$each : [v]
      list.push(...each)
      const slice = (v as any)?.$slice
      setPath(doc, k, typeof slice === 'number' ? (slice < 0 ? list.slice(slice) : list.slice(0, slice)) : list)
    }
    for (const [k, v] of Object.entries(update.$addToSet || {})) {
      const list = getPath(doc, k) ?? []
      if (!list.some((x: any) => same(x, v))) list.push(v)
      setPath(doc, k, list)
    }
    if (inserting) for (const [k, v] of Object.entries(update.$setOnInsert || {})) setPath(doc, k, v)
  }
  return {
    data,
    collection: (name: string) => ({
      findOne: async (filter: Doc) => col(name).find(doc => matches(doc, filter)) || null,
      find: (filter: Doc = {}) => {
        let rows = col(name).filter(doc => matches(doc, filter))
        const cursor = {
          sort: (spec: Record<string, number> = {}) => {
            const keys = Object.entries(spec)
            rows = [...rows].sort((a, b) => { for (const [k, dir] of keys) { const x = getPath(a, k), y = getPath(b, k); if (x < y) return -dir; if (x > y) return dir } return 0 })
            return cursor
          },
          limit: (n: number) => { rows = rows.slice(0, n); return cursor },
          project: () => cursor,
          toArray: async () => rows
        }
        return cursor
      },
      insertMany: async (docs: Doc[]) => {
        for (const doc of docs) col(name).push({ ...doc, _id: doc._id ?? new ObjectId() })
        return { insertedCount: docs.length }
      },
      createIndex: async () => 'ok',
      insertOne: async (doc: Doc) => {
        const insertedId = doc._id ?? new ObjectId()
        col(name).push({ ...doc, _id: insertedId })
        return { insertedId }
      },
      updateOne: async (filter: Doc, update: Doc, options: Doc = {}) => {
        const doc = col(name).find(d => matches(d, filter))
        if (doc) {
          applyUpdate(doc, update, false)
          return { matchedCount: 1, modifiedCount: 1, upsertedId: null }
        }
        if (options.upsert) {
          const created: Doc = { _id: new ObjectId() }
          for (const [k, v] of Object.entries(filter)) if (!isOperatorObject(v)) setPath(created, k, v)
          applyUpdate(created, update, true)
          col(name).push(created)
          return { matchedCount: 0, modifiedCount: 0, upsertedId: created._id }
        }
        return { matchedCount: 0, modifiedCount: 0, upsertedId: null }
      },
      countDocuments: async (filter: Doc = {}) => col(name).filter(d => matches(d, filter)).length,
      findOneAndUpdate: async (filter: Doc, update: Doc, options: Doc = {}) => {
        const rows = col(name).filter(d => matches(d, filter))
        if (options.sort) {
          const keys = Object.entries(options.sort) as Array<[string, number]>
          rows.sort((a, b) => { for (const [k, dir] of keys) { const x = getPath(a, k), y = getPath(b, k); if (x < y) return -dir; if (x > y) return dir } return 0 })
        }
        const doc = rows[0]
        if (!doc) return null
        applyUpdate(doc, update, false)
        return doc
      },
      updateMany: async (filter: Doc, update: Doc) => {
        const rows = col(name).filter(d => matches(d, filter))
        rows.forEach(d => applyUpdate(d, update, false))
        return { matchedCount: rows.length, modifiedCount: rows.length }
      },
      deleteOne: async (filter: Doc) => {
        const i = col(name).findIndex(d => matches(d, filter))
        if (i >= 0) col(name).splice(i, 1)
        return { deletedCount: i >= 0 ? 1 : 0 }
      }
    })
  }
}

/** Evento h3 minimo: basta il path per il middleware */
export const fakeEvent = (path = '/') => ({ path, context: {} }) as any
