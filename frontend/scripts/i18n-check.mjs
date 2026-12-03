// Lists the text each language is missing (and entries no longer used).
//   npm run i18n:check          every language
//   npm run i18n:check -- hi    one language
// Keys are found in t('...') and mark('...') calls and in src/lib/serverText.js.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const SRC = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? (name === 'locales' ? [] : files(p)) : /\.(jsx?|mjs)$/.test(name) ? [p] : []
  })
}

const keys = new Set()
const CALL = /\b(?:t|mark)\(\s*(['"])((?:\\.|(?!\1).)*)\1/g
for (const f of files(SRC)) {
  for (const m of readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '').matchAll(CALL)) keys.add(m[2].replace(/\\(['"\\])/g, '$1'))
}
const { SERVER_TEMPLATES } = await import(pathToFileURL(join(SRC, 'lib/serverText.js')).href)
SERVER_TEMPLATES.forEach((k) => keys.add(k))

const only = process.argv.slice(2).find((a) => !a.startsWith('--'))
const langs = (existsSync(join(SRC, 'locales')) ? readdirSync(join(SRC, 'locales')) : []).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3))
let bad = 0
for (const code of langs.filter((c) => !only || c === only)) {
  const dict = (await import(pathToFileURL(join(SRC, 'locales', `${code}.js`)).href)).default
  const missing = [...keys].filter((k) => !(k in dict))
  const unused = Object.keys(dict).filter((k) => !keys.has(k))
  const names = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join()
  const placeholders = Object.entries(dict).filter(([k, v]) => keys.has(k) && names(k) !== names(v))
  console.log(`${code}: ${keys.size - missing.length}/${keys.size} translated, ${missing.length} missing, ${unused.length} unused, ${placeholders.length} placeholder mismatches`)
  missing.forEach((k) => console.log(`  missing   ${JSON.stringify(k)}`))
  unused.forEach((k) => console.log(`  unused    ${JSON.stringify(k)}`))
  placeholders.forEach(([k]) => console.log(`  {mismatch} ${JSON.stringify(k)}`))
  bad += missing.length + placeholders.length
}
if (process.argv.includes('--keys')) console.log(JSON.stringify([...keys].sort(), null, 1))
process.exitCode = bad ? 1 : 0
