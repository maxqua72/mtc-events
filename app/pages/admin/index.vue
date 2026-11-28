<script setup>
definePageMeta({ layout: 'default' })

// Fetch iniziale delle ASD
const { data: associations, refresh } = await useFetch('/api/admin/associations')

// Stati per il Modal ASD
const showAsdModal = ref(false)
const selectedAsd = ref(null)

// Stati per il Modal MANAGER
const showManagerModal = ref(false)
const asdForManager = ref(null)

// MAnager Modal Edit
const showEditManagerModal = ref(false)
const selectedAsdForEdit = ref(null)
const selectedManagerForEdit = ref(null)

// --- Logica ASD ---
const openCreateModal = () => {
    selectedAsd.value = null
    showAsdModal.value = true
}

const editAsd = (asd) => {
    selectedAsd.value = asd
    showAsdModal.value = true
}

// Archiviazione (1.2.0) al posto della cancellazione: nessun dato viene perso, si può riattivare
const archiveAsd = async (asd) => {
    if (!confirm(`Archiviare "${asd.name}"?\n\nL'ASD sparisce dalle pagine pubbliche, i manager non possono più gestirla e gli eventi ricorrenti si fermano. Nessun dato viene cancellato: si può riattivare in qualsiasi momento.`)) return
    try {
        await $fetch(`/api/admin/associations/${asd._id}/archive`, { method: 'POST' })
        refresh()
    } catch (e) {
        alert(e.data?.statusMessage || 'Errore durante l\'archiviazione.')
    }
}

const restoreAsd = async (asd) => {
    if (!confirm(`Riattivare "${asd.name}"? Tornerà visibile e gestibile dai suoi manager.`)) return
    try {
        await $fetch(`/api/admin/associations/${asd._id}/restore`, { method: 'POST' })
        refresh()
    } catch (e) {
        alert(e.data?.statusMessage || 'Errore durante la riattivazione.')
    }
}


// --- Logica MANAGER ---
const handleAddManager = (asd) => {
    console.log("Aggiunta manager per ASD:", asd._id);
    asdForManager.value = asd
    showManagerModal.value = true
}

const handleRemoveManager = async (asdId, email) => {
    if (confirm(`Rimuovere i permessi per ${email}?`)) {
        try {
            await $fetch(`/api/admin/associations/${asdId}/managers?email=${email}`, { method: 'DELETE' })
            refresh()
        } catch (err) {
            alert("Errore durante la rimozione: " + (err.statusMessage || "Errore sconosciuto"))
        }
    }
}

const handleEditManager = (asd, manager) => {
    selectedAsdForEdit.value = asd
    selectedManagerForEdit.value = manager
    showEditManagerModal.value = true
}

const closeEditModal = () => {
    showEditManagerModal.value = false
    selectedManagerForEdit.value = null
    selectedAsdForEdit.value = null
}
</script>

<template>
    <div class="space-y-6">
        <div class="flex justify-between items-center bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
            <div>
                <h2 class="text-xl font-black text-chess-dark uppercase tracking-tight">Gestione Associazioni</h2>
                <p class="text-xs text-gray-500 mt-1">Configura le ASD e assegna i MANAGER globali.</p>
            </div>
            <div class="flex items-center gap-3">
                <!-- Raggiungibile anche da mobile, dove la sidebar non c'è -->
                <NuxtLink to="/admin/legal"
                    class="border border-gray-300 text-chess-dark px-4 py-3 rounded-lg text-[11px] font-black uppercase tracking-widest hover:bg-gray-50 transition-all flex items-center gap-2">
                    <Icon name="fa6-solid:file-contract" size="14" /> Documenti legali
                </NuxtLink>
                <button @click="openCreateModal"
                    class="bg-chess-dark text-chess-gold px-6 py-3 rounded-lg text-[11px] font-black uppercase tracking-widest hover:scale-105 transition-all shadow-lg flex items-center gap-2">
                    <Icon name="fa6-solid:plus" size="14" /> Nuova ASD
                </button>
            </div>
        </div>

        <div v-if="associations?.length > 0" class="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <AsdCard v-for="asd in associations" :key="asd._id" :asd="asd" 
                @edit="editAsd" @archive="archiveAsd" @restore="restoreAsd"
                @add-manager="handleAddManager" 
                @remove-manager="handleRemoveManager" 
                @edit-manager="handleEditManager" />
        </div>

        <div v-else class="bg-white border-2 border-dashed border-gray-200 rounded-xl py-20 text-center">
            <Icon name="fa6-solid:chess-board" class="text-gray-200 mb-4" size="48" />
            <p class="text-gray-400 font-bold uppercase tracking-widest text-sm">Nessuna ASD configurata</p>
        </div>

        <Teleport to="body">
            <AsdModal 
                v-if="showAsdModal" 
                :key="selectedAsd?._id || 'new'"
                :asd="selectedAsd" 
                @close="showAsdModal = false"
                @save="refresh(); showAsdModal = false" />

            <ManagerModal v-if="showManagerModal" :asd="asdForManager" @close="showManagerModal = false"
                @saved="refresh" />
            
            <ManagerEditModal 
                v-if="showEditManagerModal" 
                :asd="selectedAsdForEdit" 
                :managerEmail="selectedManagerForEdit.email" 
                @close="closeEditModal()"
                @updated="refresh(); closeEditModal()" 
            />
        </Teleport>
    </div>
</template>