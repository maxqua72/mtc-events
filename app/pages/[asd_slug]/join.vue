<template>
    <div class="min-h-screen bg-chess-dark flex flex-col items-center justify-center p-6 text-center">

        <div v-if="status === 'processing'" class="animate-pulse space-y-8">
            <div class="w-20 h-20 border-4 border-chess-gold border-t-transparent rounded-full animate-spin mx-auto">
            </div>
            <div class="space-y-3">
                <h2 class="text-white text-xl font-black uppercase tracking-widest">Verifica Iscrizione</h2>
                <p class="text-chess-gold/60 text-sm italic">Stiamo convalidando la tua tessera digitale...</p>
            </div>
        </div>

        <div v-if="status === 'input'" class="w-full max-w-sm space-y-8 animate-in fade-in duration-500">
            <div class="space-y-4">
                <div class="relative w-24 h-24 mx-auto group">
                    <div
                        class="relative w-full h-full flex items-center justify-center overflow-hidden shadow-2xl">
                        <img v-if="asdStore.info?.logo_url"
                            :src="asdStore.info.logo_url" :alt="asd_slug"
                            class="w-full h-full object-cover p-2" />
                        <Icon v-else name="fa6-solid:shield-halved" class="text-chess-gold text-4xl" />
                    </div>
                </div>

                <div class="space-y-2">
                    <h2 class="text-white text-2xl font-black uppercase tracking-tight">
                        {{ asdStore.info?.name || 'Attiva Profilo' }}
                    </h2>
                    <p class="text-chess-gold/60 text-sm">
                        Inserisci il codice di {{ useLongToken ? '9' : '6' }} caratteri ricevuto via email
                    </p>
                </div>
            </div>

            <div class="space-y-4">
                <div class="min-h-[80px] flex items-center justify-center">
                    <ShortTokenInput 
                        v-if="!useLongToken && !showAdminLogin"
                        v-model="manualToken" 
                        @submit="handleJoin" 
                        :disabled="status === 'processing'" />
                    <ManagerTokenInput 
                        v-else-if="useLongToken && !showAdminLogin"
                        v-model="manualToken" 
                        @submit="handleJoin" 
                        class="animate-in zoom-in-95" 
                        :disabled="status === 'processing'"
                    />
                    <LoginInput
                        v-else-if="showAdminLogin"
                        v-model="adminForm"
                        @submit="handleAdminLogin"
                        :disabled="status === 'processing'"
                    />
                </div>

                <p v-if="errorMessage"
                    class="text-red-500 text-[10px] font-black uppercase tracking-widest bg-red-500/10 py-2 rounded-lg">
                    {{ errorMessage }}
                </p>
                <button @click="handleJoin(manualToken)" 
                    v-if="!showAdminLogin"
                    :disabled="isButtonDisabled"
                    class="w-full py-4 font-black uppercase rounded-xl transition-all shadow-lg
                        disabled:bg-white/5 disabled:text-white/20
                        enabled:bg-chess-gold enabled:text-black enabled:hover:scale-[1.02] enabled:active:scale-95"
                    :class="{ '!bg-red-500/20 !text-red-500 border border-red-500/50': errorMessage }">
                    <span v-if="status === 'processing'" class="flex items-center justify-center gap-2">
                        <div class="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin"></div>
                        Verifica...
                    </span>

                    <span v-else-if="errorMessage">
                        Codice Errato - Riprova
                    </span>

                    <span v-else>
                        {{ (manualToken.length < 6 && !useLongToken.value) || 
                           (manualToken.length < 9 && useLongToken.value) ? 'Inserisci Codice' : 'Conferma e Accedi' }} </span>
                </button>

                <button @click="handleAdminLogin" 
                    v-if="showAdminLogin"
                    :disabled="isButtonDisabled"
                    class="w-full py-4 font-black uppercase rounded-xl transition-all shadow-lg
                        disabled:bg-white/5 disabled:text-white/20
                        enabled:bg-chess-gold enabled:text-black enabled:hover:scale-[1.02] enabled:active:scale-95"
                    :class="{ '!bg-red-500/20 !text-red-500 border border-red-500/50': errorMessage }">
                    <span v-if="status === 'processing'" class="flex items-center justify-center gap-2">
                        <div class="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin"></div>
                        Verifica...
                    </span>

                    <span v-else-if="errorMessage">
                        Credenziali errate - Riprova
                    </span>

                    <span v-else>
                        Accedi 
                    </span>
                </button>

                <button 
                    v-if="!useLongToken"
                    @click="useLongToken = true; manualToken = ''" 
                    class="text-[10px] text-white/20 hover:text-chess-gold uppercase font-black tracking-[0.2em] transition-colors"
                    >
                    Hai un codice a 9 caratteri?
                </button>
                <button 
                    v-if="useLongToken"
                    @click="useLongToken = false; manualToken = ''" 
                    class="text-[10px] text-white/20 hover:text-chess-gold uppercase font-black tracking-[0.2em] transition-colors"
                    >
                    Hai un codice a 6 caratteri?
                </button>

                <button 
                    v-if="useLongToken && !showAdminLogin"
                    @click="showAdminLogin = true; errorMessage = ''; manualToken = ''" 
                    class="text-[10px] text-white/20 hover:text-chess-gold uppercase font-black tracking-[0.2em] transition-colors"
                    >
                    Hai le creneziali di accesso?
                </button>
            </div>

            <button @click="skipToEvents"
                class="text-white/40 text-[12px] uppercase font-black tracking-widest hover:text-white transition-colors">
                Prosegui come visitatore
            </button>
        </div>

        <div v-if="status === 'force_password_change'" class="w-full max-w-sm space-y-8 animate-in fade-in duration-500">
    <div class="space-y-2">
        <div class="w-16 h-16 bg-chess-gold/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <Icon name="fa6-solid:unlock-keyhole" class="text-chess-gold text-2xl" />
        </div>
        <h2 class="text-white text-2xl font-black uppercase tracking-tight">Nuova Password</h2>
        <p class="text-chess-gold/60 text-sm">
            Al primo accesso è necessario scegliere una password sicura.
        </p>
    </div>

    <ChangePasswordInput 
        :username="adminForm.username.trim()"
        :old-password="adminForm.password"
        @success="handlePasswordChangeSuccess"
    />
    
    <p v-if="changePasswordError" class="text-red-500 text-[10px] font-black uppercase tracking-widest bg-red-500/10 py-2 rounded-lg mt-4">
        {{ changePasswordError }}
    </p>
</div>

        <!--

                        <div v-if="status === 'force_password_change'" class="w-full max-w-sm space-y-8 animate-in fade-in duration-500">
                    <div class="space-y-2">
                        <div class="w-16 h-16 bg-chess-gold/10 rounded-full flex items-center justify-center mx-auto mb-4">
                            <Icon name="fa6-solid:unlock-keyhole" class="text-chess-gold text-2xl" />
                        </div>
                        <h2 class="text-white text-2xl font-black uppercase tracking-tight">Nuova Password</h2>
                        <p class="text-chess-gold/60 text-sm">
                            Al primo accesso è necessario scegliere una password sicura.
                        </p>
                    </div>

                    <div class="space-y-4">
                        <div class="space-y-2">
                            <input 
                                v-model="changePasswordForm.newPassword" 
                                type="password" 
                                placeholder="NUOVA PASSWORD"
                                class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-4 text-white font-black uppercase outline-none focus:border-chess-gold transition-all"
                            />
                            <input 
                                v-model="changePasswordForm.confirmPassword" 
                                type="password" 
                                placeholder="CONFERMA PASSWORD"
                                class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-4 text-white font-black uppercase outline-none focus:border-chess-gold transition-all"
                            />
                        </div>

                        <p v-if="changePasswordError" class="text-red-500 text-[10px] font-black uppercase tracking-widest bg-red-500/10 py-2 rounded-lg">
                            {{ changePasswordError }}
                        </p>

                        <button 
                            @click="confirmPasswordChange"
                            :disabled="!isPasswordValid || status === 'processing_pwd'"
                            class="w-full py-4 bg-chess-gold text-black font-black uppercase rounded-xl enabled:hover:scale-[1.02] disabled:opacity-30 transition-all shadow-lg"
                        >
                            <span v-if="status === 'processing_pwd'" class="flex items-center justify-center gap-2">
                                <div class="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin"></div>
                                Aggiornamento...
                            </span>
                            <span v-else>Salva e Accedi</span>
                        </button>
                    </div>
                </div>
                -->

        <!-- STEP 2: CONSENSO LEGALE (Nuovo) -->
        <LegalConsentStep 
            v-if="status === 'legal'"
            :member-name="memberData?.name"
            :available-docs="legalDocs"
            :loading="status === 'processing_final'"
            @confirm="confirmActivation"
            @back="status = 'input'"
        />

        <div v-if="status === 'success'" class="w-full max-w-md space-y-10 animate-in zoom-in duration-500">
            <div class="space-y-6">
                <div
                    class="w-24 h-24 bg-green-500 rounded-full flex items-center justify-center mx-auto shadow-[0_0_40px_rgba(34,197,94,0.3)]">
                    <Icon name="fa6-solid:check" class="text-white text-4xl" />
                </div>

                <div class="space-y-2">
                    <h2 class="text-white text-3xl font-black tracking-tight uppercase">Ciao, {{ memberData?.name }}!
                    </h2>
                    <p class="text-chess-gold font-bold uppercase tracking-widest text-sm italic">Socio riconosciuto con
                        successo</p>
                </div>
            </div>

            <div class="grid gap-4 px-4">
                

                <button @click="skipToEvents"
                    class="w-full py-4 bg-white/5 text-white font-black uppercase rounded-xl border border-white/10 hover:bg-white/10 transition-all">
                    Vai al Calendario Eventi
                </button>
            </div>
        </div>

        <IosInstallModal v-if="pwaStore.showInstallGuidance" @close="pwaStore.showInstallGuidance = false" />

    </div>
</template>

<script setup>
const route = useRoute()
const asd_slug = route.params.asd_slug
const urlToken = route.query.t // Token lungo da email
const forceInput = route.query.force === '1' // <--- Recupera il flag di forzatura

const userStore = useUserStore()
const pwaStore = usePwaStore()
const { isPWA } = usePwaUtils()

const status = ref(urlToken ? 'processing' : 'input') // 'processing' | 'input' | 'legal' | 'success'
const manualToken = ref('')
const useLongToken = ref(false)
const memberData = ref(null)
const errorMessage = ref('')
const verifiedToken = ref('') // Salviamo il token validato per lo step finale

const showAdminLogin = ref(false)
const adminForm = ref({ username: '', password: '' })

const asdStore = useAsdStore()

const isButtonDisabled = computed(() => {
    if(showAdminLogin.value) {
        return status.value === 'processing' || !adminForm.value.username?.trim() || !adminForm.value.password?.trim()
    }
  const minLength = useLongToken.value ? 9 : 6
  return status.value === 'processing' || manualToken.value.length < minLength
})

definePageMeta({
    layout: false
})

watch(manualToken, () => {
    if (errorMessage.value) errorMessage.value = ''
})

const { data: legalDocs } = await useFetch('/api/legal/active-docs');

/**
 * Gestisce la logica di Join (sia token lungo che corto)
 */
/*
const handleJoin = async (tokenToVerify) => {
    const finalToken = typeof tokenToVerify === 'string' ? tokenToVerify : manualToken.value
    if (!finalToken ||
        (finalToken.length < 6 && !useLongToken.value) || 
        (finalToken.length < 9 && useLongToken.value) ) return

    status.value = 'processing'
    errorMessage.value = ''

    try {
        const data = await $fetch(`/api/asd/${asd_slug}/join`, {
            params: { t: finalToken }
        })

        // Salviamo i dati nello store
        memberData.value = data
        if(data.asd_profile) {
            userStore.setAsdProfile(asd_slug, data.asd_profile) // Popoliamo subito le info dell'ASD per mostrare logo/nome anche nella pagina di join
        }
        if(data.permissions) {
            userStore.setAuth(data.permissions) // Sincronizziamo anche le permissions per evitare problemi di accesso dopo il join
        }
        status.value = 'success'

        // LOGICA DI REDIRECT AUTOMATICO:
        // Se siamo già dentro la PWA, l'utente non deve vedere tasti "Installa".
        // Lo mandiamo subito agli eventi dopo 1.5s di feedback positivo.
        if (isPWA()) {
            setTimeout(() => skipToEvents(), 1500)
        }else {
            // Redirect di cortesia per chi è su browser/PC
            // Diamo 3 secondi per far vedere il segno di spunta verde
            setTimeout(() => skipToEvents(), 3000)
        }
    } catch (e) {
        status.value = 'input'
        errorMessage.value = e.statusMessage || 'Codice non valido o scaduto.'

    }
}*/

/**
 * STEP 1: Verifica il token (senza attivare ancora nulla)
 */
const handleJoin = async (tokenToVerify) => {
    const finalToken = typeof tokenToVerify === 'string' ? tokenToVerify : manualToken.value
    if (!finalToken || (finalToken.length < 6 && !useLongToken.value)) return

    status.value = 'processing'
    errorMessage.value = ''

    try {
        // Chiamata di verifica: l'endpoint deve tornare i dati del socio (nome, email) 
        // ma NON deve ancora impostare lo status 'active' nel DB
        const data = await $fetch(`/api/asd/${asd_slug}/verify-token`, {
            params: { t: finalToken }
        })

        memberData.value = data
        verifiedToken.value = finalToken
        status.value = 'legal' // Passiamo al componente del consenso
    } catch (e) {
        console.log(e)
        status.value = 'input'
        errorMessage.value = e.statusMessage || 'Codice non valido o scaduto.'
    }
}

/**
 * STEP 2: Conferma finale e salvataggio consenso
 */
const confirmActivation = async () => {
    status.value = 'processing_final'
    
    try {

        // Costruiamo il payload con le versioni e gli hash attuali
        const legalPayload = {
            docs: {
                terms: { 
                    v: legalDocs.value.terms.version, 
                    h: legalDocs.value.terms.hash 
                },
                privacy: { 
                    v: legalDocs.value.privacy.version, 
                    h: legalDocs.value.privacy.hash 
                },
                cookies: { 
                    v: legalDocs.value.cookies.version, 
                    h: legalDocs.value.cookies.hash 
                }
            }
        };

        // Identifichiamo quale ID inviare
        const targetId = memberData.value.id_membership || memberData.value.id_manager;

        // Chiamata finale che imposta status 'active' e salva legal_consent
        const data = await $fetch(`/api/asd/${asd_slug}/join`, {
            method: 'POST',
            body: { 
                id: targetId,
                role: memberData.value.role,
                t: verifiedToken.value,
                legal_acceptance: legalPayload 
            }
        })

        // Salvataggio dati e permessi come nell'originale[cite: 1]
        // --- AGGIORNAMENTO STORE PINIA ---
        // Usiamo la nuova logica additiva
        if (memberData.value.role === 'MANAGER') {
            // Se è manager, usiamo la funzione additiva che gestisce anche il cookie
            userStore.addManagerAccess(memberData.value, asd_slug)
        } else {
            // Se è socio semplice, aggiorniamo solo il profilo locale
            userStore.setAsdProfile(asd_slug, memberData.value.asd_profile)
        }
        
        status.value = 'success'

        // Redirect automatico gestito in base al device
        const delay = isPWA() ? 1500 : 3000
        setTimeout(() => skipToEvents(), delay)

    } catch (e) {
        status.value = 'legal'
        errorMessage.value = e?.statusCode === 429 ? e.statusMessage : "Errore durante l'attivazione. Riprova."
    }
}

const handleAdminLogin = async () => {
    status.value = 'processing'
    errorMessage.value = ''

    try {
        const response = await $fetch('/api/auth/login', {
            method: 'POST',
            body: { 
                username: adminForm.value.username,
                password: adminForm.value.password 
            }
        })

        if (response.must_change_password) {
            // Qui potresti cambiare 'status' in un nuovo stato 'change_password'
            // o aprire una modale dedicata
            status.value = 'force_password_change';
            return;
        }

        // L'admin riceve le sue permissions globali
        userStore.setAdminAuth(response.permissions)
        
        // Salviamo un'identità fittizia o specifica per l'admin se necessario
        memberData.value = { name: 'Amministratore', role: 'ADMIN' }
        status.value = 'success'

        setTimeout(() => skipToEvents(), 1500)
    } catch (e) {
        status.value = 'input'
        errorMessage.value = e?.statusCode === 429 ? e.statusMessage : 'Credenziali non valide.'
    }
}

const skipToEvents = () => {
    navigateTo(`/${asd_slug}/events`)
}


const changePasswordForm = ref({ newPassword: '', confirmPassword: '' })
const changePasswordError = ref('')

// Validazione locale semplice
const isPasswordValid = computed(() => {
    const { newPassword, confirmPassword } = changePasswordForm.value
    return newPassword.length >= 8 && newPassword === confirmPassword
})

/**
 * STEP 3: Conferma il cambio password (per ADMIN/MANAGER con credenziali)
 */
const confirmPasswordChange = async () => {
    status.value = 'processing_pwd'
    changePasswordError.value = ''

    try {
        const response = await $fetch('/api/auth/update-password', {
            method: 'PATCH',
            body: {
                username: adminForm.value.username,
                oldPassword: adminForm.value.password, // Usiamo la password provvisoria appena inserita
                newPassword: changePasswordForm.value.newPassword
            }
        })

        // Se il cambio va a buon fine, salviamo i permessi e procediamo
        // Il server ha già aperto la sessione: lo store la rilegge
        await userStore.setAdminAuth(response.permissions)
        memberData.value = { name: 'Amministratore', role: 'ADMIN' }
        status.value = 'success'

        setTimeout(() => skipToEvents(), 1500)
    } catch (e) {
        status.value = 'force_password_change'
        changePasswordError.value = e.statusMessage || 'Errore durante l\'aggiornamento.'
    }
}



/**
 * Gestisce il successo del cambio password inviato dal componente ChangePasswordInput
 */
const handlePasswordChangeSuccess = (permissions) => {
    changePasswordError.value = ''
    status.value = 'processing' // Mostra un feedback di caricamento immediato

    // Salviamo i permessi ricevuti nello store globale
    userStore.setAdminAuth(permissions)
    
    // Configura l'identità dell'utente corrente
    memberData.value = { name: 'Amministratore', role: 'ADMIN' }
    
    // Passa allo stato di successo e reindirizza
    status.value = 'success'
    setTimeout(() => skipToEvents(), 1500)
}

onMounted(async () => {
    // Inizializziamo il rilevamento PWA (ascolto beforeinstallprompt, etc.)
    pwaStore.initPwaDetection()

    // --- RIGA DA AGGIUNGERE PER IL TEST ---
    // Forza l'apertura del modal appena la pagina carica
    //pwaStore.showInstallGuidance = true
    // --------------------------------------

    await nextTick() // Aspetta che Pinia sia idratato

    // Se arriviamo con un token nell'URL, proviamo subito il join
    if (urlToken) {
        handleJoin(urlToken)
    } else if (forceInput) {
        // Se l'utente ha forzato l'ingresso (dal profilo), mostriamo l'input
        // anche se è già socio riconosciuto
        status.value = 'input'
    } else {
        // Altrimenti, se non siamo identificati, chiediamo il codice corto
        if (!userStore.identities[asd_slug]?.email) {
            status.value = 'input'
        } else {
            // Se è già socio, lo mandiamo via
            skipToEvents()
        }
    }
})
</script>

<style scoped>
.animate-spin {
    animation: spin 1s linear infinite;
}

@keyframes spin {
    from {
        transform: rotate(0deg);
    }

    to {
        transform: rotate(360deg);
    }
}
</style>