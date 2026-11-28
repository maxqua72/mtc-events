export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const username = body?.username;
  const password = body?.password;

  // Solo stringhe: un oggetto ({"$ne": null}) diventerebbe un operatore Mongo
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    throw createError({ statusCode: 400, statusMessage: 'Username e password obbligatori.' });
  }

  const limits = RATE_LIMITS.credentials(getClientIp(event), username);

  // Gli errori 401 contano come tentativi falliti; dopo troppi errori risponde 429
  const user = await withRateLimit(event, limits, async () => {
    const db = await getDb();

    // 1. Cerchiamo l'utente (Admin o Manager con credenziali)
    const found = await db.collection('users').findOne({
      "credentials.username": username
    });

    if (!found || !found.credentials) {
      throw createError({ statusCode: 401, statusMessage: 'Credenziali non valide.' });
    }

    // 2. Confronto dell'Hash (Protezione contro attacchi a tempo)
    if (!verifyStoredPassword(password, found.credentials)) {
      throw createError({ statusCode: 401, statusMessage: 'Credenziali non valide.' });
    }
    return found;
  });

  // Credenziali giuste: azzeriamo il contatore di questo utente da questo IP
  await resetRateLimit(limits.slice(0, 1));

  // 3. Controllo Password Provvisoria
  console.log('Utente autenticato:', user.email, 'must_change_password:', user.must_change_password)
  if (user.must_change_password) {
    // Il frontend mostra il modulo "Cambio Password": la sessione nasce dopo il cambio
    // (PATCH /api/auth/update-password), che richiede di nuovo la password provvisoria.
    return {
      must_change_password: true,
      email: user.email
    };
  }

  const sessionUser = await createCredentialsSession(event, user);

  // 6. Login Success
  return {
    success: true,
    permissions: sessionUser // Restituiamo comunque i dati per lo store Pinia
  };
});
