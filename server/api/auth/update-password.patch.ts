import { randomBytes, scryptSync } from 'node:crypto';

// Cambio password con la password attuale (anche quella provvisoria del primo accesso).
// Non richiede una sessione: chi la cambia dimostra di conoscere la password attuale.
// Ha gli stessi limiti di tentativi del login e, se riesce, apre la sessione.
export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const username = body?.username;
  const oldPassword = body?.oldPassword;
  const newPassword = body?.newPassword;

  if (typeof username !== 'string' || typeof oldPassword !== 'string' || !username.trim() || !oldPassword) {
    throw createError({ statusCode: 400, statusMessage: 'Dati incompleti.' });
  }

  const policyError = passwordPolicyError(newPassword, oldPassword);
  if (policyError) {
    throw createError({ statusCode: 400, statusMessage: policyError });
  }

  const limits = RATE_LIMITS.credentials(getClientIp(event), username);
  const db = await getDb();

  const user = await withRateLimit(event, limits, async () => {
    // 1. Recupero l'utente
    const found = await db.collection('users').findOne({
      "credentials.username": username
    });

    // Stessa risposta per utente inesistente e password sbagliata: non si scopre chi esiste
    if (!found || !found.credentials || !verifyStoredPassword(oldPassword, found.credentials)) {
      throw createError({
        statusCode: 401,
        statusMessage: 'La password attuale non è corretta.'
      });
    }
    return found;
  });

  await resetRateLimit(limits.slice(0, 1));

  // 3. Generazione nuovi dati di sicurezza (Nuovo Salt + Nuovo Hash)
  const newSalt = randomBytes(16).toString('hex');
  const newHash = scryptSync(newPassword as string, newSalt, 64).toString('hex');

  // 4. Aggiornamento sul database
  await db.collection('users').updateOne(
    { _id: user._id },
    {
      $set: {
        "credentials.password_hash": newHash,
        "credentials.salt": newSalt,
        "must_change_password": false,
        "updated_at": new Date()
      }
    }
  );

  // 5. Sessione aperta subito: il frontend non deve rifare il login
  const permissions = await createCredentialsSession(event, user);

  // Le altre sessioni aperte con la vecchia password (altri dispositivi) vengono chiuse
  const current: any = await getUserSession(event);
  await revokeUserSessions(user._id, current?.id);

  return {
    success: true,
    permissions
  };
});
