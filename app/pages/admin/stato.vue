<script setup>
// Pagina di stato del server (1.2.0, solo admin): configurazione, database, cron, email, notifiche,
// con i pulsanti per lanciare i cron e mandare un'email o una notifica di prova.
definePageMeta({ layout: 'default' })

const { data: status, refresh, pending, error } = await useFetch('/api/admin/status', { server: false })

const busy = ref(null)
const results = ref({})
const testEmail = ref('')

const fmtDate = (d) => d ? new Date(d).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
const fmtUptime = (s) => {
  if (!s && s !== 0) return '—'
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `${d} g ${h} h` : h ? `${h} h ${m} min` : `${m} min`
}
const levelClass = (level) => level === 'ok' ? 'text-green-600' : level === 'warning' ? 'text-amber-600' : 'text-red-600'
const levelIcon = (level) => level === 'ok' ? 'fa6-solid:circle-check' : level === 'warning' ? 'fa6-solid:triangle-exclamation' : 'fa6-solid:circle-xmark'

const act = async (key, fn) => {
  busy.value = key
  results.value[key] = null
  try {
    results.value[key] = { ok: true, ...(await fn()) }
  } catch (e) {
    results.value[key] = { ok: false, message: e?.data?.statusMessage || e?.statusMessage || 'Errore' }
  } finally {
    busy.value = null
    refresh()
  }
}

const runCron = (task) => act(task, async () => {
  const res = await $fetch('/api/admin/status/run-cron', { method: 'POST', body: { task } })
  return { message: res.summary || 'Eseguito' }
})

const sendTestEmail = () => act('email', async () => {
  const res = await $fetch('/api/admin/status/test-email', { method: 'POST', body: testEmail.value.trim() ? { email: testEmail.value.trim() } : {} })
  if (res.success) return { message: res.redirected_to_test_recipient ? 'Inviata (in sviluppo arriva a RESEND_TEST_RECIPIENT)' : 'Inviata' }
  return { ok: false, message: res.error ? `Non inviata: ${res.error}` : `Non inviata (${res.status || res.quota_status})` }
})

const sendTestPush = () => act('push', async () => {
  const res = await $fetch('/api/admin/status/test-push', { method: 'POST' })
  return { ok: res.success, message: `Inviata a ${res.sent} dispositivi su ${res.devices}${res.removed_tokens ? ` (${res.removed_tokens} non più validi rimossi)` : ''}` }
})
</script>

<template>
  <div class="space-y-6">
    <div class="flex justify-between items-center bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
      <div>
        <h2 class="text-xl font-black text-chess-dark uppercase tracking-tight">Stato del server</h2>
        <p class="text-xs text-gray-500 mt-1">Configurazione, cron, email e notifiche. I valori delle variabili non vengono mai mostrati.</p>
      </div>
      <button @click="refresh()" :disabled="pending"
        class="border border-gray-300 text-chess-dark px-4 py-3 rounded-lg text-[11px] font-black uppercase tracking-widest hover:bg-gray-50 flex items-center gap-2 disabled:opacity-50">
        <Icon name="fa6-solid:rotate" size="12" /> Aggiorna
      </button>
    </div>

    <p v-if="error" class="text-red-600 text-sm font-bold">Impossibile leggere lo stato: {{ error.statusMessage || error.message }}</p>

    <div v-if="status" class="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <!-- Server e database -->
      <section class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-3">
        <h3 class="text-[11px] font-black uppercase tracking-widest text-chess-dark flex items-center gap-2">
          <Icon name="fa6-solid:server" size="12" class="text-chess-gold" /> Server
        </h3>
        <dl class="grid grid-cols-2 gap-y-2 text-sm">
          <dt class="text-gray-500">Versione</dt><dd class="font-bold">{{ status.server.version }}</dd>
          <dt class="text-gray-500">Ambiente</dt><dd class="font-bold">{{ status.server.environment }}</dd>
          <dt class="text-gray-500">Avviato da</dt><dd class="font-bold">{{ fmtUptime(status.server.uptime_seconds) }}</dd>
          <dt class="text-gray-500">Database</dt>
          <dd class="font-bold" :class="status.database.ok ? 'text-green-600' : 'text-red-600'">
            {{ status.database.ok ? `Risponde (${status.database.ms} ms)` : 'Non risponde' }}
          </dd>
        </dl>
      </section>

      <!-- Configurazione -->
      <section class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-3">
        <h3 class="text-[11px] font-black uppercase tracking-widest text-chess-dark flex items-center gap-2">
          <Icon name="fa6-solid:sliders" size="12" class="text-chess-gold" /> Configurazione
        </h3>
        <ul class="space-y-2 text-sm">
          <li v-for="c in status.config" :key="c.key" class="flex items-start gap-2">
            <Icon :name="levelIcon(c.level)" size="14" :class="levelClass(c.level)" class="mt-0.5 shrink-0" />
            <span><code class="font-bold">{{ c.key }}</code> <span class="text-gray-500">— {{ c.note }}</span></span>
          </li>
        </ul>
      </section>

      <!-- Cron -->
      <section class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4 xl:col-span-2">
        <h3 class="text-[11px] font-black uppercase tracking-widest text-chess-dark flex items-center gap-2">
          <Icon name="fa6-solid:clock-rotate-left" size="12" class="text-chess-gold" /> Attività pianificate (cron)
        </h3>
        <div v-for="c in status.cron" :key="c.task" class="border border-gray-100 rounded-lg p-4 flex flex-col md:flex-row md:items-center gap-3 justify-between">
          <div class="text-sm space-y-1">
            <p class="font-black text-chess-dark">{{ c.label }} <code class="text-[11px] text-gray-400 font-normal">{{ c.endpoint }}</code></p>
            <p :class="c.late ? 'text-amber-600' : 'text-green-600'" class="font-bold">
              <Icon :name="c.late ? 'fa6-solid:triangle-exclamation' : 'fa6-solid:circle-check'" size="12" />
              {{ c.last_ok_at ? `Ultima esecuzione riuscita: ${fmtDate(c.last_ok_at)}` : 'Mai eseguito' }}
              <span v-if="c.late" class="font-normal">(attesa almeno ogni {{ c.max_age_hours }} ore: lo scheduler è configurato?)</span>
            </p>
            <p v-if="c.last" class="text-gray-500">
              Ultima: {{ fmtDate(c.last.at) }} · {{ c.last.trigger === 'admin' ? 'da questa pagina' : 'scheduler' }} ·
              <span :class="c.last.ok ? '' : 'text-red-600 font-bold'">{{ c.last.ok ? c.last.summary : `errore: ${c.last.error}` }}</span>
            </p>
            <p v-if="results[c.task]" :class="results[c.task].ok ? 'text-green-700' : 'text-red-600'" class="font-bold">{{ results[c.task].message }}</p>
          </div>
          <button @click="runCron(c.task)" :disabled="busy"
            class="bg-chess-dark text-chess-gold px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest disabled:opacity-50 shrink-0">
            {{ busy === c.task ? 'In corso…' : 'Esegui ora' }}
          </button>
        </div>
      </section>

      <!-- Email -->
      <section class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-3">
        <h3 class="text-[11px] font-black uppercase tracking-widest text-chess-dark flex items-center gap-2">
          <Icon name="fa6-solid:envelope" size="12" class="text-chess-gold" /> Email
        </h3>
        <dl class="grid grid-cols-2 gap-y-1 text-sm">
          <dt class="text-gray-500">In coda</dt><dd class="font-bold">{{ status.email.counts.pending }}</dd>
          <dt class="text-gray-500">In invio</dt><dd class="font-bold">{{ status.email.counts.sending }}</dd>
          <dt class="text-gray-500">Non inviate</dt><dd class="font-bold" :class="status.email.counts.failed ? 'text-red-600' : ''">{{ status.email.counts.failed }}</dd>
          <dt class="text-gray-500">Oggi / quota</dt><dd class="font-bold">{{ status.email.quota.dailySent }} / {{ status.email.quota.dailyLimit }}</dd>
          <dt class="text-gray-500">Mese / quota</dt><dd class="font-bold">{{ status.email.quota.monthlySent }} / {{ status.email.quota.monthlyLimit }}</dd>
          <dt class="text-gray-500">Ultima inviata</dt><dd class="font-bold">{{ fmtDate(status.email.last_sent_at) }}</dd>
        </dl>
        <div class="flex gap-2 pt-2">
          <input v-model="testEmail" type="email" placeholder="Destinatario (vuoto = la tua email)"
            class="flex-1 bg-gray-50 border border-gray-200 rounded-lg p-2 text-sm" />
          <button @click="sendTestEmail" :disabled="busy"
            class="bg-chess-dark text-chess-gold px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest disabled:opacity-50">
            {{ busy === 'email' ? 'Invio…' : 'Email di prova' }}
          </button>
        </div>
        <p v-if="results.email" :class="results.email.ok ? 'text-green-700' : 'text-red-600'" class="text-sm font-bold">{{ results.email.message }}</p>
      </section>

      <!-- Notifiche -->
      <section class="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-3">
        <h3 class="text-[11px] font-black uppercase tracking-widest text-chess-dark flex items-center gap-2">
          <Icon name="fa6-solid:bell" size="12" class="text-chess-gold" /> Notifiche push
        </h3>
        <dl class="grid grid-cols-2 gap-y-1 text-sm">
          <dt class="text-gray-500">Soci con notifiche</dt><dd class="font-bold">{{ status.push.members.people }} ({{ status.push.members.devices }} dispositivi)</dd>
          <dt class="text-gray-500">Admin e manager</dt><dd class="font-bold">{{ status.push.users.people }} ({{ status.push.users.devices }} dispositivi)</dd>
        </dl>
        <p class="text-xs text-gray-500">La prova arriva ai tuoi dispositivi: prima attiva le notifiche dal profilo (icona in alto a destra) su ciascun dispositivo.</p>
        <button @click="sendTestPush" :disabled="busy"
          class="bg-chess-dark text-chess-gold px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest disabled:opacity-50">
          {{ busy === 'push' ? 'Invio…' : 'Notifica di prova' }}
        </button>
        <p v-if="results.push" :class="results.push.ok ? 'text-green-700' : 'text-red-600'" class="text-sm font-bold">{{ results.push.message }}</p>
      </section>
    </div>
  </div>
</template>
