import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { AuthProvider, useAuth } from './lib/auth'
import { I18nProvider, useT } from './lib/i18n'
import { LiveProvider } from './lib/live'
import Alerts from './pages/Alerts'
import Bill from './pages/Bill'
import CampusMap from './pages/CampusMap'
import Challenge from './pages/Challenge'
import Community from './pages/Community'
import Contacts from './pages/Contacts'
import Dashboard from './pages/Dashboard'
import Issues from './pages/Issues'
import Live from './pages/Live'
import Login from './pages/Login'
import Notifications from './pages/Notifications'
import Readings from './pages/Readings'
import Targets from './pages/Targets'
import Usage from './pages/Usage'
import Users from './pages/Users'

function RequireAuth({ roles, children }) {
  const { user, loading } = useAuth()
  const { t } = useT()
  if (loading) return <div className="p-10 text-center text-sm text-faint">{t('Loading…')}</div>
  if (!user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />
  return children
}

const STAFF = ['admin', 'manager']

export default function App() {
  return (
    <I18nProvider>
      <BrowserRouter>
        <AuthProvider>
          <LiveProvider>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route element={<RequireAuth><Layout /></RequireAuth>}>
                <Route index element={<Dashboard />} />
                <Route path="usage" element={<Usage />} />
                <Route path="alerts" element={<Alerts />} />
                <Route path="issues" element={<Issues />} />
                <Route path="bill" element={<Bill />} />
                <Route path="challenge" element={<Challenge />} />
                <Route path="map" element={<RequireAuth roles={STAFF}><CampusMap /></RequireAuth>} />
                <Route path="live" element={<RequireAuth roles={STAFF}><Live /></RequireAuth>} />
                <Route path="readings" element={<RequireAuth roles={STAFF}><Readings /></RequireAuth>} />
                <Route path="community" element={<RequireAuth roles={STAFF}><Community /></RequireAuth>} />
                <Route path="contacts" element={<RequireAuth roles={STAFF}><Contacts /></RequireAuth>} />
                <Route path="notifications" element={<RequireAuth roles={STAFF}><Notifications /></RequireAuth>} />
                <Route path="targets" element={<RequireAuth roles={STAFF}><Targets /></RequireAuth>} />
                <Route path="users" element={<RequireAuth roles={['admin']}><Users /></RequireAuth>} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </LiveProvider>
        </AuthProvider>
      </BrowserRouter>
    </I18nProvider>
  )
}
