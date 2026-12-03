// The landing page: what Spark Watch does, a live-looking preview, and sign-in.
// Everything moving here (tiles, the line, the alert toast) is a mock-up that runs in the browser;
// it does not need the backend. People who ask their device for less motion get a still page.
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { LanguagePicker, ThemeSwitch } from '../components/Preferences'
import { Button, CountUp, ErrorNote, Field, Icon, Input } from '../components/ui'
import { useAuth } from '../lib/auth'
import { ALERT_KIND } from '../lib/format'
import { LANGS, mark, useT } from '../lib/i18n'

const DEMO = [
  { role: mark('Admin'), email: 'admin@sparkwatch.dev', password: 'admin123' },
  { role: mark('Manager'), email: 'manager@sparkwatch.dev', password: 'manager123' },
  { role: mark('Resident'), email: 'resident@sparkwatch.dev', password: 'resident123' },
]

const STEPS = [
  { icon: 'zap', title: mark('Meters report every hour'), text: mark('Each wing has an electricity and a water meter. Readings arrive live, by CSV or typed in.') },
  { icon: 'alert', title: mark('Four checks run on every reading'), text: mark('Over the limit, a sudden spike, lights left on at night, water that never stops. Each is compared with what is normal for that meter and hour.') },
  { icon: 'send', title: mark('The right person hears in minutes'), text: mark('The warden gets an SMS in their language, with the place and the cost. One tap sends it on to the plumber or electrician.') },
]

const FEATURES = [
  { icon: 'droplet', tone: 'text-water', title: mark('Leaks caught at 3 AM'), text: mark('Water that flows all night is flagged before anyone wakes up.') },
  { icon: 'bulb', tone: 'text-spark', title: mark('Lights left on'), text: mark('Night use far above a wing’s normal level raises an alert.') },
  { icon: 'receipt', tone: 'text-good', title: mark('Every alert has a price'), text: mark('Waste shown in rupees a month, so the costly problems get fixed first.') },
  { icon: 'chart', tone: 'text-spark', title: mark('Forecast and bill'), text: mark('The next 30 days predicted, with a slab-wise bill estimate.') },
  { icon: 'leaf', tone: 'text-good', title: mark('Eco-challenge'), text: mark('Wings ranked by the cut per person, so big wings are not punished.') },
  { icon: 'globe', tone: 'text-water', title: mark('Six languages'), text: mark('English and five Indian languages, in the app and in SMS.') },
]

// Example alerts shown one after another in the preview's toast. The costs are what the
// backend's impact.py works out for the demo data's leak and night alerts.
const SAMPLE_ALERTS = [
  { kind: 'leak', where: 'Nilgiri · NLG-F2-E-W', cost: 747, dot: 'bg-crit' },
  { kind: 'night', where: 'Aravali · ARV-F1-W-E', cost: 4803, dot: 'bg-bad' },
  { kind: 'spike', where: 'Shivalik · SHV-F3-E-E', cost: null, dot: 'bg-warn' },
]

function useCalm() {
  const [calm] = useState(() => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  return calm
}

/** Adds the "shown" class when the element scrolls into view (index.css fades it up). */
function Reveal({ children, className = '', delay = 0 }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    if (!('IntersectionObserver' in window)) { el.classList.add('shown'); return undefined }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { el.classList.add('shown'); io.disconnect() }
    }, { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} className={`reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>
}

// A day-shaped electricity curve with a little wobble; the preview line scrolls through it.
const curve = (i) => {
  const h = i % 24
  const base = 9 + 6 * Math.exp(-((h - 21) ** 2) / 8) + 4 * Math.exp(-((h - 8) ** 2) / 4) - (h < 6 ? 4 : 0)
  return Math.max(2, base + Math.sin(i * 1.7) * 1.2)
}

/** The animated mock dashboard on the landing page. */
function Preview() {
  const { t } = useT()
  const calm = useCalm()
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (calm) return undefined
    const id = setInterval(() => setTick((n) => n + 1), 1200)
    return () => clearInterval(id)
  }, [calm])

  const points = Array.from({ length: 36 }, (_, i) => curve(i + tick))
  const line = points.map((v, i) => `${(i / 35) * 100},${40 - (v / 22) * 36}`).join(' ')
  const round = Math.floor(tick / 4)
  const toast = SAMPLE_ALERTS[round % SAMPLE_ALERTS.length]
  // 18 wings; one turns red and another amber for a while, as alerts come and go.
  const tiles = Array.from({ length: 18 }, (_, i) => {
    const hot = (round * 7) % 18
    return i === hot ? 'bg-crit' : i === (hot + 5) % 18 ? 'bg-warn' : 'bg-good'
  })

  return (
    <div className="relative">
      <div className="absolute -inset-8 rounded-[32px] bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--color-spark)_20%,transparent),transparent)] blur-2xl" aria-hidden="true" />
      <div className="relative overflow-hidden rounded-2xl border border-edge bg-panel shadow-2xl" aria-hidden="true">
        <div className="flex items-center gap-1.5 border-b border-edge px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-crit/70" /><span className="h-2.5 w-2.5 rounded-full bg-warn/70" /><span className="h-2.5 w-2.5 rounded-full bg-good/70" />
          <span className="ml-3 text-[11px] text-faint">sparkwatch · {t('Dashboard')}</span>
          <span className="ml-auto flex items-center gap-1.5 text-[11px] text-good">
            <span className="relative flex h-2 w-2"><span className="ping absolute inline-flex h-full w-full rounded-full bg-good" /><span className="relative inline-flex h-2 w-2 rounded-full bg-good" /></span>
            {t('Live')}
          </span>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          <div className="rounded-xl border border-edge bg-panel-2 p-3">
            <div className="text-[11px] text-dim">{t('Electricity today')}</div>
            <div className="num mt-1 text-xl font-semibold text-spark">{Math.round(780 + points[35] * 6)} kWh</div>
          </div>
          <div className="rounded-xl border border-edge bg-panel-2 p-3">
            <div className="text-[11px] text-dim">{t('Water today')}</div>
            <div className="num mt-1 text-xl font-semibold text-water">{(22.4 + (tick % 9) * 0.1).toFixed(1)} kL</div>
          </div>
          <div className="rounded-xl border border-edge bg-panel-2 p-3">
            <div className="text-[11px] text-dim">{t('Open alerts')}</div>
            <div className="num mt-1 text-xl font-semibold text-crit">{2 + (round % 2)}</div>
          </div>
          <div className="rounded-xl border border-edge bg-panel-2 p-3 sm:col-span-2">
            <div className="text-[11px] text-dim">{t('Electricity, last 36 hours')}</div>
            <svg viewBox="0 0 100 42" preserveAspectRatio="none" className="mt-2 h-24 w-full">
              <defs>
                <linearGradient id="landing-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-spark)" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="var(--chart-spark)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <polygon points={`0,42 ${line} 100,42`} fill="url(#landing-fill)" />
              <polyline points={line} fill="none" stroke="var(--chart-spark)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
          <div className="rounded-xl border border-edge bg-panel-2 p-3">
            <div className="text-[11px] text-dim">{t('Campus map')}</div>
            <div className="mt-2 grid grid-cols-6 gap-1.5">
              {tiles.map((c, i) => (
                <span key={i} className={`h-5 rounded transition-colors duration-700 ${c}`} style={{ opacity: c === 'bg-good' ? 0.55 : 0.9 }} />
              ))}
            </div>
          </div>
        </div>
      </div>
      <div key={round} className="toast-cycle absolute -bottom-7 right-6 hidden w-72 rounded-xl border border-edge bg-panel p-3 shadow-2xl sm:block" aria-hidden="true">
        <div className="flex items-center gap-2 text-xs">
          <span className={`h-2 w-2 rounded-full ${toast.dot}`} />
          <span className="font-semibold">{ALERT_KIND[toast.kind]}</span>
          <span className="ml-auto text-faint">{t('just now')}</span>
        </div>
        <div className="mt-1 text-xs text-dim">{toast.where}</div>
        {toast.cost && <div className="mt-1 text-xs font-medium text-warn">{t('About ₹{amount} a month', { amount: toast.cost.toLocaleString('en-IN') })}</div>}
      </div>
    </div>
  )
}

function LiveDot() {
  return (
    <span className="relative flex h-2 w-2">
      <span className="ping absolute inline-flex h-full w-full rounded-full bg-good" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-good" />
    </span>
  )
}

export default function Login() {
  const { user, login } = useAuth()
  const { t, tr, lang, setLang } = useT()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to="/" replace />

  const submit = async (e, creds) => {
    e?.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(creds?.email ?? email, creds?.password ?? password)
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const stats = [
    { v: '36', l: t('meters watched'), c: 'text-spark' },
    { v: '4', l: t('anomaly detectors'), c: 'text-water' },
    { v: '6', l: t('languages, in the app and in SMS'), c: 'text-good' },
    { v: '₹747', l: t('a month saved by fixing one leak'), c: 'text-warn' },
  ]

  return (
    <div className="relative min-h-full overflow-x-hidden">
      {/* slow-moving colour and a faint grid behind the top of the page */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[760px] overflow-hidden" aria-hidden="true">
        <div className="grid-bg absolute inset-0 opacity-60" />
        <div className="blob -left-24 top-10 h-80 w-80 bg-[color-mix(in_srgb,var(--color-spark)_30%,transparent)]" />
        <div className="blob right-0 top-40 h-96 w-96 bg-[color-mix(in_srgb,var(--color-water)_24%,transparent)]" style={{ animationDelay: '-6s' }} />
      </div>

      <header className="relative z-10 mx-auto flex max-w-6xl items-center gap-3 px-5 py-5">
        <img src="/spark.svg" alt="" className="h-9 w-9" />
        <span className="text-lg font-semibold tracking-tight">Spark Watch</span>
        <nav className="ml-6 hidden gap-5 text-sm text-dim md:flex">
          <a href="#how" className="transition hover:text-ink">{t('How it works')}</a>
          <a href="#features" className="transition hover:text-ink">{t('Features')}</a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LanguagePicker className="hidden w-48 sm:flex" />
          <ThemeSwitch />
        </div>
      </header>

      {/* hero: the promise on the left, sign-in on the right */}
      <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-5 pb-14 pt-6 lg:grid-cols-[1.15fr_.85fr] lg:pt-12">
        <div className="page-in">
          <span className="inline-flex items-center gap-2 rounded-full border border-edge bg-panel/80 px-3 py-1 text-xs text-dim backdrop-blur">
            <LiveDot />{t('Watching 36 meters across 3 hostels')}
          </span>
          <h1 className="mt-5 max-w-xl text-balance text-3xl font-semibold leading-[1.15] tracking-tight sm:text-5xl">
            {t("You can't save what you can't see.")}{' '}
            <span className="text-glow">{t('Now you can.')}</span>
          </h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-dim">
            {t('Electricity and water for every hostel, floor and wing, with leaks and night-time waste caught within hours instead of at the end of the month.')}
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button variant="primary" className="px-5 py-2.5" disabled={busy} onClick={() => submit(null, DEMO[0])}>
              <Icon name="live" />{t('Open the live demo')}
            </Button>
            <Button className="px-5 py-2.5" onClick={() => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })}>
              {t('See how it works')}
            </Button>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-2 text-xs">
            {LANGS.map((l) => (
              <button
                key={l.code}
                type="button"
                lang={l.code}
                onClick={() => setLang(l.code)}
                aria-pressed={lang === l.code}
                className={`rounded-full border px-2.5 py-1 transition ${lang === l.code
                  ? 'border-spark bg-spark-soft text-spark' : 'border-edge bg-panel/70 text-dim hover:border-spark hover:text-ink'}`}
              >
                {l.name}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={submit} className="page-in relative rounded-2xl border border-edge bg-panel/90 p-6 shadow-2xl backdrop-blur sm:p-7" style={{ animationDelay: '.1s' }}>
          <h2 className="text-lg font-semibold">{t('Sign in')}</h2>
          <p className="mt-1 text-sm text-faint">{t('Wardens, the estate office and residents each see their own part of campus.')}</p>
          <div className="mt-5 space-y-4">
            <Field label={t('Email')}>
              <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label={t('Password')}>
              <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            <ErrorNote error={tr(error)} />
            <Button variant="primary" className="w-full py-2.5" disabled={busy}>{busy ? t('Signing in…') : t('Sign in')}</Button>
          </div>
          <div className="mt-6 border-t border-edge pt-5">
            <div className="mb-2 text-xs font-medium text-faint">{t('Demo accounts')}</div>
            <div className="grid grid-cols-3 gap-2">
              {DEMO.map((d) => (
                <button
                  key={d.role}
                  type="button"
                  disabled={busy}
                  onClick={() => submit(null, d)}
                  className="rounded-lg border border-edge bg-panel-2 px-2 py-2 text-xs text-dim transition hover:-translate-y-0.5 hover:border-spark hover:text-ink"
                >
                  {t(d.role)}
                </button>
              ))}
            </div>
          </div>
        </form>
      </section>

      <section className="relative z-10 mx-auto max-w-5xl px-5 pb-20">
        <Reveal><div className="float"><Preview /></div></Reveal>
      </section>

      {/* numbers */}
      <section className="relative z-10 border-y border-edge bg-panel/60">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-5 py-10 md:grid-cols-4">
          {stats.map((s, i) => (
            <Reveal key={s.v} delay={i * 80}>
              <div className={`num text-3xl font-semibold tracking-tight ${s.c}`}><CountUp value={s.v} duration={1400} /></div>
              <div className="mt-1 text-sm text-dim">{s.l}</div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="relative z-10 mx-auto max-w-6xl scroll-mt-6 px-5 py-20">
        <Reveal><h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('How it works')}</h2></Reveal>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal key={s.title} delay={i * 120}>
              <div className="lift relative h-full rounded-2xl border border-edge bg-panel p-6 shadow-[var(--shadow-card)]">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-spark-soft text-spark"><Icon name={s.icon} className="h-5 w-5" /></span>
                  <span className="num text-sm font-semibold text-faint">0{i + 1}</span>
                </div>
                <h3 className="mt-4 font-semibold">{t(s.title)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-dim">{t(s.text)}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* features */}
      <section id="features" className="relative z-10 scroll-mt-6 border-t border-edge bg-panel/40">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <Reveal><h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('Built for hostels, not factories')}</h2></Reveal>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => (
              <Reveal key={f.title} delay={(i % 3) * 90}>
                <div className="lift flex h-full gap-4 rounded-2xl border border-edge bg-panel p-5 shadow-[var(--shadow-card)]">
                  <span className={`grid h-10 w-10 flex-none place-items-center rounded-xl bg-panel-2 ${f.tone}`}><Icon name={f.icon} className="h-5 w-5" /></span>
                  <div>
                    <h3 className="font-semibold">{t(f.title)}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-dim">{t(f.text)}</p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* closing call to action */}
      <section className="relative z-10 mx-auto max-w-6xl px-5 py-20">
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl border border-edge bg-panel p-8 text-center shadow-[var(--shadow-card)] sm:p-12">
            <div className="blob left-1/3 top-0 h-64 w-64 bg-[color-mix(in_srgb,var(--color-spark)_22%,transparent)]" aria-hidden="true" />
            <h2 className="relative text-2xl font-semibold tracking-tight sm:text-3xl">{t('See a leak caught before morning')}</h2>
            <p className="relative mx-auto mt-3 max-w-lg text-dim">{t('Open the demo as the campus admin, start a leak from the Live page and watch the alert, the SMS and the cost arrive.')}</p>
            <Button variant="primary" className="relative mt-6 px-6 py-2.5" disabled={busy} onClick={() => submit(null, DEMO[0])}>
              <Icon name="live" />{t('Open the live demo')}
            </Button>
          </div>
        </Reveal>
      </section>

      <footer className="relative z-10 border-t border-edge">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 py-6 text-xs text-faint">
          <img src="/spark.svg" alt="" className="h-5 w-5" />
          <span>Spark Watch · {t('campus energy & water')}</span>
          <span className="ml-auto">{t('Made by team DEV OR DIE')}</span>
        </div>
      </footer>
    </div>
  )
}
