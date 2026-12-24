import { Component, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { LayoutDashboard, Package, PackagePlus, Building2, Users, BookOpenCheck, Stamp, CreditCard, Sparkles, Menu, X, LogOut, CircleHelp, ChevronRight } from 'lucide-react'
import { api, SIGNED_OUT_EVENT } from './api.js'
import { Button, Notice, LoadingState } from './components/ui.jsx'
import AuthPage from './pages/AuthPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import ShipmentsPage from './pages/ShipmentsPage.jsx'
import ShipmentWorkspace from './pages/ShipmentWorkspace.jsx'
import NewShipmentPage from './pages/NewShipmentPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import TeamPage from './pages/TeamPage.jsx'
import RegulationsPage from './pages/RegulationsPage.jsx'
import ToolsPage from './pages/ToolsPage.jsx'
import Assistant from './components/Assistant.jsx'

// ---------- contexts ----------
const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)
const NoticeContext = createContext(null)
export const useNotices = () => useContext(NoticeContext)
const ReferenceContext = createContext(null)
const DeploymentContext = createContext(null)
/** Public deployment settings from /api/config: operator contact, whether sign-up is open, whether plans are on sale. */
export const useDeployment = () => useContext(DeploymentContext)
export const useReference = () => useContext(ReferenceContext)

// ---------- hash router ----------
const LEGACY = { dashboard: '/dashboard', create: '/shipments/new', shipments: '/shipments', checklist: '/shipments', documents: '/shipments', customs: '/tools/customs', billing: '/tools/billing', validator: '/tools/customs' }
function parseHash() {
  let hash = window.location.hash.replace(/^#/, '') || '/dashboard'
  if (!hash.startsWith('/')) hash = LEGACY[hash] || '/dashboard'
  const [pathPart, query = ''] = hash.split('?')
  const parts = pathPart.split('/').filter(Boolean)
  return { path: pathPart, parts, query: new URLSearchParams(query) }
}
export function useRoute() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => { const onChange = () => setRoute(parseHash()); window.addEventListener('hashchange', onChange); return () => window.removeEventListener('hashchange', onChange) }, [])
  return route
}
export const navigate = path => { window.location.hash = path.startsWith('#') ? path : `#${path}` }

// ---------- unsaved-changes guard ----------
const dirtyForms = new Set()
export function useUnsavedGuard(dirty, key) {
  useEffect(() => { if (dirty) dirtyForms.add(key); else dirtyForms.delete(key); return () => dirtyForms.delete(key) }, [dirty, key])
}
export const hasUnsavedChanges = () => dirtyForms.size > 0
export const confirmLeave = () => !hasUnsavedChanges() || window.confirm('You have unsaved changes. Leave this page and discard them?')
window.addEventListener('beforeunload', event => { if (dirtyForms.size) { event.preventDefault(); event.returnValue = '' } })

export default function App() {
  const [auth, setAuth] = useState(undefined)
  const [reference, setReference] = useState(null)
  const [deployment, setDeployment] = useState(null)
  const [notices, setNotices] = useState([])
  const route = useRoute()

  const refresh = useCallback(async () => { try { setAuth(await api.get('/api/auth/me')) } catch { setAuth(null) } }, [])
  useEffect(() => { refresh(); api.get('/api/reference').then(setReference).catch(() => {}); api.get('/api/config').then(setDeployment).catch(() => {}) }, [refresh])
  const notify = useCallback((tone, text, options = {}) => { const id = Date.now() + Math.random(); setNotices(current => [...current.slice(-3), { id, tone, text, ...options }]); if (tone !== 'danger') setTimeout(() => setNotices(current => current.filter(n => n.id !== id)), 7000) }, [])
  const noticeApi = useMemo(() => ({ notify, success: text => notify('success', text), error: text => notify('danger', text), info: text => notify('info', text), warn: text => notify('warning', text) }), [notify])
  // When the server stops recognising the session, go back to sign-in. If the user was saving something or a form has
  // unsaved input, stay on the page instead and say how to keep it: signing in again in another tab restores the
  // session for this one.
  const [sessionEnded, setSessionEnded] = useState(false)
  useEffect(() => {
    let lastWarned = 0
    const onSignedOut = event => {
      if (event.detail?.write || hasUnsavedChanges()) {
        if (Date.now() - lastWarned > 10_000) { lastWarned = Date.now(); notify('danger', 'Your session has ended, so nothing was saved. To keep what you typed, sign in again in another browser tab and then try again here.') }
        return
      }
      setSessionEnded(true); setAuth(null)
    }
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut)
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut)
  }, [notify])
  useEffect(() => { if (auth) setSessionEnded(false) }, [auth])
  const can = useCallback(permission => Boolean(auth?.permissions?.includes(permission)), [auth])
  const authValue = useMemo(() => ({ auth, can, refresh, setAuth, signOut: async () => { try { await api.post('/api/auth/logout') } catch { /* ignore */ } setAuth(null); navigate('/login') } }), [auth, can, refresh])

  if (auth === undefined) return <div className="app-loading"><LoadingState label="Starting TradeGrid…"/></div>
  const authRoutes = ['login', 'register', 'reset']
  if (!auth) {
    if (!authRoutes.includes(route.parts[0])) { navigate('/login'); return null }
    return <AuthContext.Provider value={authValue}><NoticeContext.Provider value={noticeApi}><DeploymentContext.Provider value={deployment}><AuthPage mode={route.parts[0]} sessionEnded={sessionEnded} /></DeploymentContext.Provider></NoticeContext.Provider></AuthContext.Provider>
  }
  if (authRoutes.includes(route.parts[0])) { navigate('/dashboard'); return null }

  return <AuthContext.Provider value={authValue}><NoticeContext.Provider value={noticeApi}><ReferenceContext.Provider value={reference}><DeploymentContext.Provider value={deployment}>
    <Shell route={route} notices={notices} dismiss={id => setNotices(current => current.filter(n => n.id !== id))} />
  </DeploymentContext.Provider></ReferenceContext.Provider></NoticeContext.Provider></AuthContext.Provider>
}

const NAV = [
  { group: 'Workspace', items: [['/dashboard', 'Dashboard', LayoutDashboard], ['/shipments', 'Shipments', Package], ['/shipments/new', 'New shipment', PackagePlus, 'shipments.write']] },
  { group: 'Organisation', items: [['/settings', 'Company settings', Building2], ['/team', 'Team & access', Users], ['/regulations', 'Regulatory sources', BookOpenCheck]] },
  { group: 'Tools', items: [['/tools/customs', 'Customs worksheet', Stamp], ['/tools/billing', 'Plans', CreditCard, null, 'billing']] }
]

function Shell({ route, notices, dismiss }) {
  const { auth, can, signOut } = useAuth()
  const deployment = useDeployment()
  // The Plans page is only offered when the operator has connected payment links; otherwise there is nothing to buy.
  const available = feature => !feature || (feature === 'billing' && Boolean(deployment?.billing?.connected))
  const [mobileNav, setMobileNav] = useState(false)
  const [assistant, setAssistant] = useState(false)
  const [assistantShipment, setAssistantShipment] = useState(null)
  useEffect(() => { setMobileNav(false); window.scrollTo(0, 0) }, [route.path])
  const go = path => { if (confirmLeave()) navigate(path) }
  const section = route.parts[0]
  let page
  if (section === 'dashboard' || !section) page = <DashboardPage/>
  else if (section === 'shipments' && route.parts[1] === 'new') page = <NewShipmentPage/>
  else if (section === 'shipments' && route.parts[1]) page = <ShipmentWorkspace id={route.parts[1]} tab={route.parts[2] || 'overview'} onContext={setAssistantShipment} openAssistant={() => setAssistant(true)}/>
  else if (section === 'shipments') page = <ShipmentsPage query={route.query}/>
  else if (section === 'settings') page = <SettingsPage/>
  else if (section === 'team') page = <TeamPage/>
  else if (section === 'regulations') page = <RegulationsPage/>
  else if (section === 'tools') page = <ToolsPage tool={route.parts[1] || 'customs'}/>
  else page = <Notice tone="warning" title="Page not found">The address {route.path} does not exist. <a href="#/dashboard">Go to the dashboard</a>.</Notice>
  const active = path => (path === '/shipments' ? section === 'shipments' && route.parts[1] !== 'new' : route.path.startsWith(path))

  return <div className="app-shell">
    <div className={`nav-overlay ${mobileNav ? 'show' : ''}`} onClick={() => setMobileNav(false)}/>
    <aside className={`sidebar ${mobileNav ? 'open' : ''}`} aria-label="Main navigation">
      <div className="side-brand"><Brand/><button type="button" className="icon-btn mobile-only" aria-label="Close menu" onClick={() => setMobileNav(false)}><X/></button></div>
      <nav>{NAV.map(group => <div key={group.group} className="nav-group"><span className="nav-group-label">{group.group}</span>{group.items.filter(([, , , permission, feature]) => (!permission || can(permission)) && available(feature)).map(([path, label, Icon]) => <a key={path} href={`#${path}`} onClick={event => { event.preventDefault(); go(path) }} className={active(path) ? 'active' : ''} aria-current={active(path) ? 'page' : undefined}><Icon size={18} aria-hidden="true"/><span>{label}</span></a>)}</div>)}</nav>
      <div className="side-bottom">
        <div className="side-note"><Sparkles size={16} aria-hidden="true"/><span>Preparation workspace. Not a customs authority; no filings are submitted.{deployment?.operator?.supportEmail && <> Help: <a href={`mailto:${deployment.operator.supportEmail}`}>{deployment.operator.supportEmail}</a></>}</span></div>
        <div className="user-card"><div className="avatar" aria-hidden="true">{initials(auth.user.name)}</div><div className="user-meta"><b>{auth.user.name}</b><small>{auth.organization.name} · {roleLabel(auth.role)}</small></div><button type="button" className="icon-btn" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={17}/></button></div>
      </div>
    </aside>
    <div className="main">
      <header className="topbar">
        <button type="button" className="icon-btn mobile-only" aria-label="Open menu" onClick={() => setMobileNav(true)}><Menu/></button>
        <div className="crumb"><span>{auth.organization.name}</span><ChevronRight size={14} aria-hidden="true"/><b>{crumbFor(route)}</b></div>
        <div className="top-actions"><Button variant="ghost" size="small" icon={CircleHelp} onClick={() => setAssistant(true)}>Guidance</Button></div>
      </header>
      <main className="content" id="main">
        <div className="notice-stack" aria-live="polite">{notices.map(n => <Notice key={n.id} tone={n.tone} onClose={() => dismiss(n.id)}>{n.text}</Notice>)}</div>
        {deployment?.storage?.ephemeral && <Notice tone="warning" title="Demonstration server">Everything stored here is erased whenever this server restarts. Do not rely on it for real shipments.</Notice>}
        <PageErrorBoundary key={route.path}>{page}</PageErrorBoundary>
      </main>
    </div>
    <Assistant open={assistant} close={() => setAssistant(false)} shipment={section === 'shipments' && route.parts[1] && route.parts[1] !== 'new' ? assistantShipment : null}/>
  </div>
}

/** Keeps a fault in one page from blanking the whole app: the menu stays usable and the user is told what happened. */
class PageErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { console.error('Page failed to render:', error, info?.componentStack) } // eslint-disable-line no-console
  render() {
    if (!this.state.error) return this.props.children
    return <Notice tone="danger" title="This page could not be displayed" actions={<><Button variant="ghost" size="small" onClick={() => window.location.reload()}>Reload</Button><Button variant="ghost" size="small" onClick={() => navigate('/dashboard')}>Go to the dashboard</Button></>}>Something in this page failed while it was being drawn. Your saved records are not affected. Technical detail: {String(this.state.error?.message || this.state.error)}</Notice>
  }
}

export function Brand() { return <div className="brand"><div className="brand-mark" aria-hidden="true"><span/><span/><span/><span/></div><strong>TradeGrid</strong></div> }
const initials = name => String(name || '?').split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('')
const roleLabel = role => ({ admin: 'Administrator', operations: 'Operations', reviewer: 'Reviewer', readonly: 'Read-only' }[role] || role)
const crumbFor = route => ({ dashboard: 'Dashboard', shipments: route.parts[1] === 'new' ? 'New shipment' : route.parts[1] ? 'Shipment workspace' : 'Shipments', settings: 'Company settings', team: 'Team & access', regulations: 'Regulatory sources', tools: route.parts[1] === 'billing' ? 'Plans' : 'Customs worksheet' }[route.parts[0]] || 'TradeGrid')
