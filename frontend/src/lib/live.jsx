// One WebSocket for the whole app. Pages subscribe to readings, alerts and issues as they arrive.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { getToken } from './api'
import { useAuth } from './auth'
import { tr } from './i18n'

const LiveContext = createContext(null)
const MAX_TOASTS = 4

export function LiveProvider({ children }) {
  const { user } = useAuth()
  const [connected, setConnected] = useState(false)
  const [toasts, setToasts] = useState([])
  const [lastReadingAt, setLastReadingAt] = useState(null)
  const listeners = useRef(new Set())
  const soundOn = useRef(localStorage.getItem('sparkwatch.sound') !== 'off')

  const subscribe = useCallback((fn) => {
    listeners.current.add(fn)
    return () => listeners.current.delete(fn)
  }, [])

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  useEffect(() => {
    if (!user) return undefined
    let ws
    let retry
    let ping
    let stopped = false

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(getToken() || '')}`)
      ws.onopen = () => {
        setConnected(true)
        ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 25000)
      }
      ws.onclose = () => {
        setConnected(false)
        clearInterval(ping)
        if (!stopped) retry = setTimeout(connect, 3000)
      }
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.type === 'readings' && msg.items.length) setLastReadingAt(msg.items[0].ts)
        if (msg.type === 'alert' && !msg.update) {
          const a = msg.alert
          setToasts((t) => [{ id: `a${a.id}`, alert: a }, ...t].slice(0, MAX_TOASTS))
          notify(a, soundOn.current)
        }
        listeners.current.forEach((fn) => fn(msg))
      }
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(retry)
      clearInterval(ping)
      ws?.close()
    }
  }, [user])

  const setSound = (on) => {
    soundOn.current = on
    localStorage.setItem('sparkwatch.sound', on ? 'on' : 'off')
  }

  return (
    <LiveContext.Provider value={{ connected, subscribe, toasts, dismiss, lastReadingAt, setSound, soundOn }}>
      {children}
    </LiveContext.Provider>
  )
}

export const useLive = () => useContext(LiveContext)

/** Call `fn(message)` for every live message while the component is mounted. */
export function useLiveEvents(fn) {
  const { subscribe } = useLive()
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => subscribe((m) => ref.current(m)), [subscribe])
}

// Browser notification + a short beep for high and critical alerts.
function notify(alert, sound) {
  if (!['critical', 'high'].includes(alert.severity)) return
  if (sound) beep(alert.severity === 'critical' ? 880 : 660)
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    new Notification(`Spark Watch: ${alert.building_name}`, { body: tr(alert.message), icon: '/spark.svg' })
  }
}

let audioCtx
function beep(freq) {
  try {
    audioCtx ||= new AudioContext()
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.08, audioCtx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35)
    osc.connect(gain).connect(audioCtx.destination)
    osc.start()
    osc.stop(audioCtx.currentTime + 0.35)
  } catch {
    // Audio is optional.
  }
}
