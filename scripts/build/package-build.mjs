// scripts/build/package-build.mjs
// Crea build.zip (eseguito da `npm run build` come postbuild, solo su Windows).
//
// Nitro mette alcune librerie in .output/server/node_modules/.nitro/<nome>@<versione> e in
// node_modules lascia solo dei collegamenti (junction) verso quelle cartelle. Compress-Archive
// ignora i collegamenti: senza questo passaggio nello zip mancherebbero pacchetti come jose,
// gaxios e google-auth-library, e il server non partirebbe.
// Qui .output viene copiata in una cartella temporanea seguendo i collegamenti (file veri),
// poi compressa con lo stesso contenuto di prima: .output e mtc-events-deps.json.
import { cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = resolve(import.meta.dirname, '..', '..')
const OUTPUT = join(ROOT, '.output')
const DEPS = join(ROOT, 'mtc-events-deps.json')
const ZIP = join(ROOT, 'build.zip')

if (!existsSync(OUTPUT)) throw new Error('.output non trovata: eseguire prima nuxt build')

/**
 * Dipendenze per lo script di deploy sul server, che copia mtc-events-deps.json come package.json
 * in .output/server ed esegue `npm install --omit=dev`. npm elimina da node_modules tutto ciò che
 * non è elencato, quindi l'elenco deve essere COMPLETO: tutte le librerie che Nitro ha incluso nella
 * build (.output/server/package.json, versioni esatte) più quelle del file mtc-events-deps.json del
 * progetto (librerie inserite nel bundle, protobufjs, sharp). Le librerie binarie di Windows
 * (@img/sharp-win32-*) sono escluse: sul server npm installa quelle per Linux.
 */
const deployDependencies = () => {
  const nitro = JSON.parse(readFileSync(join(OUTPUT, 'server', 'package.json'), 'utf8')).dependencies || {}
  const extra = JSON.parse(readFileSync(DEPS, 'utf8')).dependencies || {}
  const deps = {}
  for (const [name, version] of Object.entries({ ...nitro, ...extra })) {
    if (/^@img\/sharp-(libvips-)?(win32|darwin)/.test(name)) continue
    deps[name] = version
  }
  return Object.fromEntries(Object.entries(deps).sort(([a], [b]) => a.localeCompare(b)))
}

const staging = mkdtempSync(join(tmpdir(), 'mtc-events-build-'))
try {
  cpSync(OUTPUT, join(staging, '.output'), { recursive: true, dereference: true })
  writeFileSync(join(staging, 'mtc-events-deps.json'), JSON.stringify({ dependencies: deployDependencies() }, null, 2) + '\n')

  // Controllo: in node_modules non deve restare nessun collegamento
  const links = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      const stat = lstatSync(path)
      if (stat.isSymbolicLink()) links.push(path)
      else if (stat.isDirectory()) walk(path)
    }
  }
  walk(join(staging, '.output', 'server', 'node_modules'))
  if (links.length) throw new Error(`Collegamenti rimasti nella copia: ${links.slice(0, 5).join(', ')}`)

  if (existsSync(ZIP)) rmSync(ZIP)
  execFileSync('powershell', [
    '-NoProfile', '-Command',
    `Set-Location -LiteralPath '${staging}'; Compress-Archive -Path .output, mtc-events-deps.json -DestinationPath '${ZIP}' -CompressionLevel Optimal`
  ], { stdio: 'inherit' })
  console.log(`build.zip creato (${readdirSync(join(staging, '.output', 'server', 'node_modules')).length} pacchetti in .output/server/node_modules)`)
} finally {
  rmSync(staging, { recursive: true, force: true })
}
