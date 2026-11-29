// eslint.config.mjs (1.2.0)
// Configurazione generata da @nuxt/eslint (regole per Vue, TypeScript e auto-import di Nuxt/Nitro),
// con alcune regole allentate per il codice esistente: diventano avvisi, non errori, così il lint
// blocca solo i problemi veri e il codice si può migliorare un po' alla volta.
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  {
    ignores: ['.output/**', '.nuxt/**', 'node_modules/**', 'public/**', 'docs/**', 'build.zip']
  },
  {
    rules: {
      // Il codice usa molti `any` (dati MongoDB senza schema): da ridurre nel tempo
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // Nomi dei componenti e delle pagine esistenti (index, join, stato...)
      'vue/multi-word-component-names': 'off',
      // console è voluto nel server (log); le regole su cosa scrivere le controlla tests/server/log-hygiene.test.ts
      'no-console': 'off',
      // Vue 3 ammette più radici nel template
      'vue/no-multiple-template-root': 'off',
      // Alcuni componenti modificano l'oggetto ricevuto come prop (form condivisi): da rivedere, intanto avviso
      'vue/no-mutating-props': 'warn',
      // Regole solo di stile sui template: il codice esistente non le segue e non indicano errori
      'vue/first-attribute-linebreak': 'off',
      'vue/attributes-order': 'off',
      'vue/html-self-closing': 'off',
      'vue/attribute-hyphenation': 'off',
      'vue/v-on-event-hyphenation': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/html-indent': 'off',
      'vue/html-closing-bracket-newline': 'off'
    }
  },
  {
    // Nei test si tolgono proprietà dinamiche da process.env e dai dati finti
    files: ['tests/**'],
    rules: { '@typescript-eslint/no-dynamic-delete': 'off' }
  },
  {
    // Script per mongosh: globali della shell
    files: ['scripts/**/*.mongosh.js'],
    languageOptions: { globals: { db: 'readonly', print: 'readonly', printjson: 'readonly', quit: 'readonly', require: 'readonly', process: 'readonly', Buffer: 'readonly' } }
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } }
  }
)
