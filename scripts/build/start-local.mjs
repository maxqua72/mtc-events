// scripts/build/start-local.mjs
// Avvia sul PC la build di produzione (npm run build, poi npm run start:local).
//
// `node .output/server/index.mjs` da solo non parte: il bundle importa 'protobufjs/minimal' senza
// estensione, che Node rifiuta. Sul server lo corregge lo script di deploy; qui basta indirizzare
// l'import al file giusto, senza toccare .output.
//
// Le variabili si leggono da .env. Attenzione: è la build di produzione, quindi le email partono
// davvero verso i destinatari reali (RESEND_TEST_RECIPIENT vale solo in sviluppo).
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..', '..')
const SERVER = resolve(ROOT, '.output', 'server', 'index.mjs')
const ENV_FILE = resolve(ROOT, '.env')

if (!existsSync(SERVER)) throw new Error('.output non trovata: eseguire prima npm run build')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

// Solo da questo PC: per un telefono serve comunque HTTPS (un tunnel, o il server di prova)
process.env.HOST ||= '127.0.0.1'
process.env.PORT ||= '3000'
process.env.PUBLIC_BASE_URL ||= `http://localhost:${process.env.PORT}`

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === 'protobufjs/minimal' ? 'protobufjs/minimal.js' : specifier, context)
})

await import(pathToFileURL(SERVER).href)
