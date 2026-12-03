// Languages for the whole app.
//
// The key of every translation is the English text itself: t('Open alerts') shows "Open alerts" in
// English and the matching entry of locales/<code>.js in any other language. A missing entry falls
// back to English, so a half-translated language never breaks a page.
//
// Placeholders: t('{n} open alerts', { n: 3 }). Keep keys as plain string literals (no template
// strings) so `npm run i18n:check` can find every key and list the ones a language is missing.
// Labels kept in tables are wrapped in mark('...') where they are written and t(label) where shown.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { SERVER_TEMPLATES } from './serverText'

export const LANGUAGES = [
  { code: 'en', name: 'English', english: 'English' },
  { code: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { code: 'bn', name: 'বাংলা', english: 'Bengali' },
  { code: 'mr', name: 'मराठी', english: 'Marathi' },
  { code: 'ta', name: 'தமிழ்', english: 'Tamil' },
  { code: 'te', name: 'తెలుగు', english: 'Telugu' },
]

// Each language file is loaded only when someone picks it (Vite splits them into separate chunks).
const LOADERS = import.meta.glob('../locales/*.js')
const RELOADED = 'sparkwatch.reloadedForLang'
const loaderFor = (code) => LOADERS[`../locales/${code}.js`]
export const LANGS = LANGUAGES.filter((l) => l.code === 'en' || loaderFor(l.code))

const STORAGE_KEY = 'sparkwatch.lang'
let current = { lang: 'en', dict: {} } // read by t() outside React too (format.js labels, dates)

const fill = (text, vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k]))) : text

/** Translate a fixed piece of UI text. */
export function t(key, vars) {
  return fill(current.dict[key] ?? key, vars)
}

// Text written by the server (alert messages, coach tips, error details) arrives in English with
// numbers inside. Each template in serverText.js becomes a pattern; the numbers are lifted out
// and put into the translated template.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const COMPILED = SERVER_TEMPLATES.map((tpl) => {
  const seen = []
  const src = tpl.split(/(\{\w+\})/).map((part) => {
    const m = /^\{(\w+)\}$/.exec(part)
    if (!m) return escape(part)
    if (seen.includes(m[1])) return `\\k<${m[1]}>` // same placeholder twice: must be the same text
    seen.push(m[1])
    return `(?<${m[1]}>.+?)`
  }).join('')
  return { tpl, re: new RegExp(`^${src}$`, 's') }
})

/** Mark text for translation where it is defined (menus, tables of labels) and translate it later
    with t(label) where it is drawn. mark() itself changes nothing; it only lets the key checker find it. */
export const mark = (text) => text

/** Translate text that came from the server; unknown text is shown as it is. */
export function tr(text) {
  if (typeof text !== 'string' || current.lang === 'en') return text
  if (current.dict[text]) return current.dict[text]
  for (const { tpl, re } of COMPILED) {
    const m = re.exec(text)
    if (m && current.dict[tpl]) {
      const vars = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, tr(v)]))
      return fill(current.dict[tpl], vars)
    }
  }
  return text
}

/** Locale for dates and numbers, always with Latin digits so figures look the same in every language. */
export const locale = () => (current.lang === 'en' ? 'en-IN' : `${current.lang}-IN-u-nu-latn`)
export const currentLang = () => current.lang

function savedLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) return saved
  } catch { /* storage blocked: fall through */ }
  // First visit: use the browser's language if we have it.
  const wanted = (navigator.languages || [navigator.language || 'en']).map((l) => l.slice(0, 2))
  return wanted.find((c) => LANGS.some((l) => l.code === c)) || 'en'
}

const I18nContext = createContext({ lang: 'en', setLang: () => {}, t, tr })

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState('en')
  const [ready, setReady] = useState(() => savedLang() === 'en')

  const setLang = useCallback(async (code) => {
    const load = code === 'en' ? null : loaderFor(code)
    if (!load) code = 'en'
    let dict = {}
    if (load) {
      try {
        dict = (await load()).default
        sessionStorage.removeItem(RELOADED)
      } catch {
        // The page is older than the server: a new version went live and renamed the language files.
        // Remember the choice and reload once, so the new page opens in this language.
        try { localStorage.setItem(STORAGE_KEY, code) } catch { /* ignore */ }
        if (!sessionStorage.getItem(RELOADED)) { sessionStorage.setItem(RELOADED, '1'); window.location.reload() }
        return
      }
    }
    current = { lang: code, dict }
    try { localStorage.setItem(STORAGE_KEY, code) } catch { /* ignore */ }
    document.documentElement.lang = code
    setLangState(code)
  }, [])

  useEffect(() => {
    const saved = savedLang()
    if (saved !== 'en') setLang(saved).finally(() => setReady(true))
  }, [setLang])

  // New functions on every language change, so every component using useT() draws again.
  const value = useMemo(() => ({ lang, setLang, t: (k, v) => t(k, v), tr: (x) => tr(x) }), [lang, setLang])
  return <I18nContext.Provider value={value}>{ready ? children : null}</I18nContext.Provider>
}

/** const { t, tr, lang, setLang } = useT() */
export const useT = () => useContext(I18nContext)
