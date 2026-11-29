// server/tasks/generators/rolling.ts
// Generazione notturna degli eventi ricorrenti (avviata dal cron /api/cron/rolling).
// Per ogni generatore attivo e pubblicato: se la "scorta" di eventi sta per finire
// (rolling_trigger_days prima dell'ultimo giorno coperto), genera fino a oggi + rolling_days.
export default defineTask({
  meta: {
    name: 'generators:rolling',
    description: 'Generazione notturna automatica degli eventi ricorrenti'
  },
  async run() {
    const db = await getDb()
    const now = new Date()

    // Generatori attivi e pubblicati, escluse le ASD archiviate
    const generators = await db.collection('generators').find({
      status: 'active',
      is_published: true,
      association_id: { $nin: await archivedAsdIds(db) }
    }).toArray()

    let totalEventsCreated = 0
    let skipped = 0
    const details: any[] = []

    for (const gen of generators) {
      if (!isRollingDue(gen, now)) { skipped++; continue }

      const daysToCover = Number(gen.recurrence?.rolling_days) || 30
      const result = await executeRolling(db, gen, targetDayFromToday(daysToCover, now), now)
      totalEventsCreated += result.count

      if (result.count > 0) {
        details.push({
          generator_id: gen._id,
          name: gen.title || 'Senza nome',
          created: result.count,
          upTo: result.last_date ? toDay(result.last_date) : null
        })
      }
    }

    return {
      result: `Processati ${generators.length} generatori (${skipped} con scorta sufficiente)`,
      total_created: totalEventsCreated,
      details: details.length > 0 ? details : 'Nessun nuovo evento srotolato'
    }
  }
})
