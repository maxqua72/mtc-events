// tests/server/rolling.test.ts
// Generazione degli eventi ricorrenti: calendario nel fuso dell'ASD, inizio/fine del generatore,
// campi copiati, idempotenza, rolling_trigger_days.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ObjectId } from 'mongodb'
import { createFakeDb } from '../helpers/fake-db'
import { safeError } from '../../server/utils/safe-log'
import {
  addDays,
  buildOccurrence,
  dayInTimezone,
  executeRolling,
  isRollingDue,
  isoWeekday,
  planRolling,
  toDay
} from '../../server/utils/rolling'

beforeEach(() => {
  vi.stubGlobal('safeError', safeError)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const gen = (over: any = {}) => ({
  _id: new ObjectId(),
  association_id: new ObjectId(),
  title: 'Gioco libero',
  start_time: '21:00',
  start_date: '2026-01-01',
  end_date: '2027-12-31',
  status: 'active',
  is_published: true,
  recurrence: { days_of_week: [2], rolling_days: 30, rolling_trigger_days: 7, direct_publish: true, last_rolling_date: null },
  ...over
})

describe('calendario', () => {
  it('giorno nel fuso dell\'ASD, non del server', () => {
    // 23:30 UTC del 31 dicembre = 00:30 del 1° gennaio a Roma
    expect(dayInTimezone(new Date('2026-12-31T23:30:00Z'), 'Europe/Rome')).toBe('2027-01-01')
    expect(dayInTimezone(new Date('2026-12-31T23:30:00Z'), 'UTC')).toBe('2026-12-31')
  })

  it('giorni della settimana (1 = lunedì, 7 = domenica) e passaggio all\'ora legale', () => {
    expect(isoWeekday('2026-11-29')).toBe(7) // domenica
    expect(isoWeekday('2026-11-30')).toBe(1) // lunedì
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29') // notte del cambio d'ora
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('toDay accetta stringhe e date salvate a mezzogiorno', () => {
    expect(toDay('2026-12-01T00:00:00.000Z')).toBe('2026-12-01')
    expect(toDay(new Date('2026-12-01T12:00:00'))).toBe('2026-12-01')
    expect(toDay(null)).toBeNull()
  })
})

describe('planRolling', () => {
  it('tutti i martedì da oggi alla data obiettivo', () => {
    const plan = planRolling(gen(), '2026-12-31', '2026-12-01')!
    expect(plan.days).toEqual(['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29'])
    expect(plan.coveredUntil).toBe('2026-12-31')
  })

  it('non crea eventi prima dell\'inizio del generatore né nel passato', () => {
    expect(planRolling(gen({ start_date: '2026-12-10' }), '2026-12-31', '2026-12-01')!.days[0]).toBe('2026-12-15')
    expect(planRolling(gen({ start_date: '2020-01-01' }), '2026-12-10', '2026-12-05')!.days).toEqual(['2026-12-08'])
  })

  it('si ferma alla fine del generatore', () => {
    const plan = planRolling(gen({ end_date: '2026-12-10' }), '2026-12-31', '2026-12-01')!
    expect(plan.days).toEqual(['2026-12-01', '2026-12-08'])
    expect(plan.coveredUntil).toBe('2026-12-10')
  })

  it('riparte dal giorno dopo l\'ultimo coperto; niente se è già tutto coperto', () => {
    const g = gen({ recurrence: { ...gen().recurrence, last_rolling_date: new Date('2026-12-15T12:00:00') } })
    expect(planRolling(g, '2026-12-31', '2026-12-01')!.days).toEqual(['2026-12-22', '2026-12-29'])
    expect(planRolling(g, '2026-12-10', '2026-12-01')).toBeNull()
  })

  it('domenica (7) inclusa; giorni non validi ignorati', () => {
    const g = gen({ recurrence: { days_of_week: [7, 9, 0] } })
    expect(planRolling(g, '2026-12-13', '2026-12-01')!.days).toEqual(['2026-12-06', '2026-12-13'])
  })
})

describe('buildOccurrence', () => {
  it('copia solo i campi dell\'evento; programma con la data dell\'occorrenza', () => {
    const g = gen({
      association_id: '6b08aa9c91717e219382e263',
      program: [{ date: '2026-01-01', start_time: '21:00', description: 'Torneo lampo' }],
      registration_time: new Date('2026-01-01'),
      internal: 'no'
    })
    const ev = buildOccurrence(g, '2026-12-08')
    expect(ev).toMatchObject({ title: 'Gioco libero', start_time: '21:00', is_published: true, generator_id: g._id })
    expect(ev.association_id).toBeInstanceOf(ObjectId)
    expect(ev.program).toEqual([{ date: '2026-12-08', start_time: '21:00', description: 'Torneo lampo' }])
    for (const k of ['status', 'recurrence', 'registration_time', 'internal']) expect(ev).not.toHaveProperty(k)
    expect(toDay(ev.start_date)).toBe('2026-12-08')
    expect(toDay(ev.end_date)).toBe('2026-12-08')
  })

  it('pubblicato solo con direct_publish', () => {
    expect(buildOccurrence(gen({ recurrence: { days_of_week: [2] } }), '2026-12-08').is_published).toBe(false)
  })
})

describe('executeRolling', () => {
  it('idempotente: un secondo rolling non crea doppioni; last_rolling_date = ultimo giorno coperto', async () => {
    const g = gen()
    const db = createFakeDb({ events: [], generators: [g] })
    const now = new Date('2026-12-01T08:00:00Z')

    const first = await executeRolling(db, g, '2026-12-31', now)
    expect(first.count).toBe(5)
    expect(toDay(g.recurrence.last_rolling_date)).toBe('2026-12-31')

    // stesso generatore com'era prima (es. rolling manuale partito insieme al cron)
    const stale = { ...g, recurrence: { ...g.recurrence, last_rolling_date: null } }
    const second = await executeRolling(db, stale, '2026-12-31', now)
    expect(second.count).toBe(0)
    expect(db.data.events).toHaveLength(5)
  })

  it('salta le date già presenti, crea le mancanti', async () => {
    const g = gen()
    const db = createFakeDb({
      events: [{ _id: new ObjectId(), generator_id: g._id, start_date: new Date('2026-12-08T12:00:00') }],
      generators: [g]
    })
    const out = await executeRolling(db, g, '2026-12-15', new Date('2026-12-01T08:00:00Z'))
    expect(out.count).toBe(2)
    expect(db.data.events.map(e => toDay(e.start_date)).sort()).toEqual(['2026-12-01', '2026-12-08', '2026-12-15'])
  })
})

describe('isRollingDue (task notturno)', () => {
  const now = new Date('2026-12-10T08:00:00Z')
  it('subito se non è mai stato fatto', () => {
    expect(isRollingDue(gen(), now)).toBe(true)
  })
  it('solo quando mancano rolling_trigger_days alla fine della scorta', () => {
    const coveredTo = (day: string) => gen({ recurrence: { ...gen().recurrence, last_rolling_date: `${day}T12:00:00.000Z` } })
    expect(isRollingDue(coveredTo('2026-12-31'), now)).toBe(false) // 21 giorni di scorta, trigger 7
    expect(isRollingDue(coveredTo('2026-12-17'), now)).toBe(true) // 7 giorni
    expect(isRollingDue(coveredTo('2026-12-05'), now)).toBe(true) // scorta finita
  })
})
