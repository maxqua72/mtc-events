// server/plugins/session-revoke-on-logout.ts
// Logout (DELETE /api/_auth/session o clearUserSession): oltre a cancellare il cookie,
// segna la sessione come revocata nel registro, così una copia del cookie non vale più.
export default defineNitroPlugin(() => {
  sessionHooks.hook('clear', async (_data: any, event: any) => {
    try {
      const session: any = await getUserSession(event)
      if (session?.id && sessionHasIdentity(session)) await revokeSession(session.id)
    } catch (error) {
      console.error('[SESSIONI] Revoca al logout non riuscita:', safeError(error))
    }
  })
})
