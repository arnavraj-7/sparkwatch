import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { AuthProvider, useAuth } from './lib/auth'
import { LiveProvider } from './lib/live'
import Alerts from './pages/Alerts'
import Community from './pages/Community'
import Dashboard from './pages/Dashboard'
import Live from './pages/Live'
import Login from './pages/Login'
import Readings from './pages/Readings'
import Usage from './pages/Usage'

function RequireAuth({ roles, children }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="p-10 text-center text-sm text-faint">Loading…</div>
  if (!user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />
  return children
}

const STAFF = ['admin', 'manager']

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <LiveProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<RequireAuth><Layout /></RequireAuth>}>
              <Route index element={<Dashboard />} />
              <Route path="usage" element={<Usage />} />
              <Route path="alerts" element={<Alerts />} />
              <Route path="live" element={<RequireAuth roles={STAFF}><Live /></RequireAuth>} />
              <Route path="readings" element={<RequireAuth roles={STAFF}><Readings /></RequireAuth>} />
              <Route path="community" element={<RequireAuth roles={STAFF}><Community /></RequireAuth>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </LiveProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
