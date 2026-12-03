// Light and dark mode.
//
// The colours are CSS variables in index.css: dark values by default, light values under
// html[data-theme='light']. Switching theme only changes that attribute, so every page and chart
// follows without re-rendering. The choice is 'system' (follow the OS), 'light' or 'dark', saved
// in localStorage; index.html applies it before the first paint so the page never flashes.
import { useSyncExternalStore } from 'react'

const KEY = 'sparkwatch.theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set()

function readPref() {
  try { return localStorage.getItem(KEY) || 'system' } catch { return 'system' }
}

let pref = readPref()
const resolve = (p) => (p === 'system' ? (media.matches ? 'dark' : 'light') : p)

function apply() {
  const theme = resolve(pref)
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0c0e11' : '#f6f7f9')
  listeners.forEach((fn) => fn())
}

media.addEventListener('change', () => pref === 'system' && apply())
apply()

/** Choose 'system', 'light' or 'dark'. */
export function setThemePref(next) {
  pref = next
  try { localStorage.setItem(KEY, next) } catch { /* ignore */ }
  const root = document.documentElement
  root.classList.add('theme-fade') // animate this one change only
  apply()
  setTimeout(() => root.classList.remove('theme-fade'), 250)
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
let snapshot = { pref, theme: resolve(pref) }
const getSnapshot = () => {
  const theme = resolve(pref)
  if (snapshot.pref !== pref || snapshot.theme !== theme) snapshot = { pref, theme }
  return snapshot
}

/** const { pref, theme, setPref, toggle } = useTheme() */
export function useTheme() {
  const s = useSyncExternalStore(subscribe, getSnapshot)
  return { ...s, setPref: setThemePref, toggle: () => setThemePref(s.theme === 'dark' ? 'light' : 'dark') }
}
