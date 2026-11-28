<script setup>
/**
 * Gestore Notifiche Universale (admin, manager e soci).
 * In automatico registra il dispositivo per l'ASD corrente SOLO se il permesso è già concesso:
 * la prima richiesta di permesso parte dal pulsante "Attiva notifiche" del profilo (un tocco
 * dell'utente è obbligatorio su iPhone). Il token viene registrato per ogni ASD seguita.
 */
const userStore = useUserStore()
const route = useRoute()
const { syncFcmToken } = useFcmSync()

watch(
  () => [route.params?.asd_slug, userStore?.auth, userStore?.identities],
  (newValues) => {
    const slug = newValues?.[0]
    if (slug) syncFcmToken(slug)
  },
  { deep: true, immediate: true }
)
</script>

<template>
  <div v-if="false" />
</template>
