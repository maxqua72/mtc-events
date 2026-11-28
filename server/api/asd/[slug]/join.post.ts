// Non importiamo modelli, usiamo l'istanza del database direttamente
import { ObjectId } from 'mongodb';
export default defineEventHandler(async (event) => {
  const asd_slug = getRouterParam(event, 'slug');
  const body = await readBody(event);
  const { id, role, t: token, legal_acceptance } = body;

  const db = await getDb()
  if (!db) {
    throw createError({ statusCode: 500, statusMessage: 'Database non disponibile' });
  }

  // Solo stringhe: un oggetto ({"$ne": null}) diventerebbe un operatore Mongo
  if (typeof id !== 'string' || typeof token !== 'string' || !token || token.length > 64
      || !legal_acceptance || typeof legal_acceptance !== 'object'
      || (role !== 'MANAGER' && role !== 'MEMBER')) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Dati incompleti.',
    });
  }
  if (!ObjectId.isValid(id)) {
    throw createError({ statusCode: 400, statusMessage: 'ID non valido.' });
  }

  // 1. Recuperiamo l'ASD per validare lo slug
  const asd = await db.collection('associations').findOne({ slug: asd_slug, ...ACTIVE_ASD });
  if (!asd) throw createError({ statusCode: 404, statusMessage: 'ASD non trovata' });

  const collectionName = role === 'MANAGER' ? 'managers' : 'memberships';

  // Prepariamo il filtro di sicurezza: ID + Token
  const filter: any = { 
    _id: new ObjectId(id),
    association_id: asd._id // Fondamentale: l'ID deve appartenere a QUESTA ASD 
  };

  if (role === 'MANAGER') {
    filter.manager_token = token; 
  } else if (role === 'MEMBER'){
    // Per i soci verifichiamo lo short o il codice lungo
    filter.$or = [
      { short_token: token },
      { join_token:  token }
    ];
    filter.status = 'active'; // Solo soci attivi possono fare la join
  }

  // IP della connessione (o del proxy dichiarato con TRUST_PROXY_HOPS): X-Forwarded-For da solo si può falsificare
  const clientIp = getClientIp(event);

  // Arricchiamo il log legale con IP e timestamp del server
  const finalLegalData = {
    ...legal_acceptance,
    ip: clientIp,
    accepted_at: new Date()
  };

  // Coppie ID/codice sbagliate (401) contano come tentativi falliti: dopo troppi errori 429
  const result = await withRateLimit(event, RATE_LIMITS.accessCode(getClientIp(event), String(asd_slug)), async () => {
    const updated = await db.collection(collectionName).findOneAndUpdate(
      filter, // Il doppio controllo avviene qui
      {
        $set: {
          legal_acceptance: finalLegalData
        }
      },
      { returnDocument: 'after' }
    );

    if (!updated) {
      // Se non troviamo il record, significa che la coppia ID/Token non è valida
      throw createError({
        statusCode: 401,
        statusMessage: 'Validazione fallita: ID o Token non corrispondono.'
      });
    }
    return updated;
  });

  // Socio: da qui in poi il server lo riconosce dalla sessione (cookie), senza credenziali.
  // Il manager ha già la sessione aperta da verify-token.
  if (role === 'MEMBER') {
    await setMemberSession(event, asd.slug, result._id);
  }

  return {
    legal_acceptance: result.legal_acceptance
  };
});