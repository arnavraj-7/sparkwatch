import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Button, ErrorNote, Field, Input } from '../components/ui'
import { useAuth } from '../lib/auth'

const DEMO = [
  { role: 'Admin', email: 'admin@sparkwatch.dev', password: 'admin123' },
  { role: 'Manager', email: 'manager@sparkwatch.dev', password: 'manager123' },
  { role: 'Resident', email: 'resident@sparkwatch.dev', password: 'resident123' },
]

export default function Login() {
  const { user, login } = useAuth()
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

  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="relative hidden overflow-hidden border-r border-edge bg-panel lg:block">
        <div className="absolute inset-0 opacity-[0.5]" style={{
          backgroundImage: 'radial-gradient(circle at 20% 20%, rgba(245,165,36,.25), transparent 45%), radial-gradient(circle at 80% 80%, rgba(56,189,248,.18), transparent 45%)',
        }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <img src="/spark.svg" alt="" className="h-10 w-10" />
            <span className="text-lg font-semibold">Spark Watch</span>
          </div>
          <div>
            <h1 className="max-w-md text-4xl font-semibold leading-tight tracking-tight">
              You can't save what you can't see.
            </h1>
            <p className="mt-4 max-w-md text-dim">
              Electricity and water for every hostel, floor and wing, with leaks and night-time waste
              caught within hours instead of at the end of the month.
            </p>
          </div>
          <div className="flex gap-8 text-sm text-dim">
            <div><div className="num text-2xl font-semibold text-spark">24×7</div>meter monitoring</div>
            <div><div className="num text-2xl font-semibold text-water">4</div>anomaly detectors</div>
            <div><div className="num text-2xl font-semibold text-good">₹</div>waste in rupees</div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div className="mb-6 lg:hidden flex items-center gap-2">
            <img src="/spark.svg" alt="" className="h-8 w-8" /><span className="font-semibold">Spark Watch</span>
          </div>
          <h2 className="text-xl font-semibold">Sign in</h2>
          <Field label="Email">
            <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <ErrorNote error={error} />
          <Button variant="primary" className="w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>

          <div className="pt-4">
            <div className="mb-2 text-xs font-medium text-faint">Demo accounts</div>
            <div className="grid grid-cols-3 gap-2">
              {DEMO.map((d) => (
                <button
                  key={d.role}
                  type="button"
                  disabled={busy}
                  onClick={() => submit(null, d)}
                  className="rounded-lg border border-edge bg-panel px-2 py-2 text-xs text-dim transition hover:border-spark hover:text-ink"
                >
                  {d.role}
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
