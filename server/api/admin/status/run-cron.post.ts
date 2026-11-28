// server/api/admin/status/run-cron.post.ts
// Lancia subito un task pianificato (come farebbe lo scheduler) e ne registra l'esito.
// Il rolling rispetta rolling_trigger_days come quello notturno.
export default defineEventHandler(async (event) => {
  const { task } = await validateBody(event, runCronSchema)
  try {
    const result = await runRecordedTask(task, 'admin')
    return { success: true, summary: summarizeTaskResult(task, result) }
  } catch (error) {
    throw createError({ statusCode: 500, statusMessage: `Esecuzione non riuscita: ${safeError(error).slice(0, 150)}` })
  }
})
