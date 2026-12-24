import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { api } from '../api.js'
import { Button, Field, Notice } from '../components/ui.jsx'
import { useAuth, useDeployment, navigate, Brand } from '../App.jsx'

export default function AuthPage({ mode, sessionEnded }) {
  const { setAuth } = useAuth()
  const deployment = useDeployment()
  // On an invite-only server a new organisation can be created only until the first one exists.
  const inviteOnly = deployment ? !deployment.registration.canCreateOrganisation : false
  const operator = deployment?.operator
  const [form, setForm] = useState({ email: '', password: '', name: '', organizationName: '', inviteCode: '', token: '', joinMode: 'create' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState('')
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }))

  const submit = async event => {
    event.preventDefault(); if (busy) return
    setBusy(true); setError(null)
    try {
      if (mode === 'login') { setAuth(await api.post('/api/auth/login', { email: form.email, password: form.password })); navigate('/dashboard') }
      else if (mode === 'register') {
        const body = { email: form.email, password: form.password, name: form.name }
        if (inviteOnly || form.joinMode === 'join') body.inviteCode = form.inviteCode; else body.organizationName = form.organizationName
        setAuth(await api.post('/api/auth/register', body)); navigate('/dashboard')
      } else { await api.post('/api/auth/reset-password', { token: form.token, password: form.password }); setDone('Password updated. You can sign in now.') }
    } catch (cause) { setError(cause) } finally { setBusy(false) }
  }

  return <div className="auth-layout">
    <aside className="auth-aside">
      <Brand/>
      <h1>Export documentation, prepared once and reviewed before it ships.</h1>
      <p>TradeGrid keeps one structured shipment record that powers commercial invoices, packing lists, a versioned requirements checklist, evidence records and an internal review trail for Malaysian SME exporters.</p>
      <ul>
        <li>Deterministic rules with official-source citations and review dates</li>
        <li>Separate states for information, documents, user-reported filings and reviewer verification</li>
        <li>Organisation-scoped access with administrator, operations, reviewer and read-only roles</li>
      </ul>
      <small>TradeGrid assists with preparation and record-keeping. It does not submit declarations, issue permits, certify origin or guarantee clearance.</small>
    </aside>
    <main className="auth-main">
      <form className="auth-card" onSubmit={submit} noValidate>
        <h2>{mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create your account' : 'Set a new password'}</h2>
        {deployment?.storage?.ephemeral && <Notice tone="warning" title="Demonstration server">Everything stored here, including accounts, is erased whenever this server restarts. Do not enter real company records.</Notice>}
        {sessionEnded && mode === 'login' && !error && <Notice tone="info" title="Your session has ended">Sign in again to continue.</Notice>}
        {error && <Notice tone="danger" onClose={() => setError(null)}>{error.message}</Notice>}
        {done && <Notice tone="success">{done} <a href="#/login">Sign in</a></Notice>}
        {mode === 'register' && <Field label="Your name" required>{props => <input {...props} value={form.name} onChange={e => update('name', e.target.value)} autoComplete="name" maxLength={200}/>}</Field>}
        {mode !== 'reset' && <Field label="Email" required>{props => <input {...props} type="email" value={form.email} onChange={e => update('email', e.target.value)} autoComplete="email" maxLength={200}/>}</Field>}
        {mode === 'reset' && <Field label="Reset token" required help="Your administrator issued this token from Team & access.">{props => <input {...props} value={form.token} onChange={e => update('token', e.target.value)} maxLength={200}/>}</Field>}
        <Field label={mode === 'login' ? 'Password' : 'New password'} required help={mode !== 'login' ? 'At least 10 characters.' : undefined}>{props => <input {...props} type="password" value={form.password} onChange={e => update('password', e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={200}/>}</Field>
        {mode === 'register' && <>
          {inviteOnly ? <Notice tone="info">This server accepts new accounts by invitation only. Ask your organisation's administrator for an invite code.</Notice> : <div className="segmented" role="radiogroup" aria-label="Workspace">
            <button type="button" role="radio" aria-checked={form.joinMode === 'create'} className={form.joinMode === 'create' ? 'active' : ''} onClick={() => update('joinMode', 'create')}>Create an organisation</button>
            <button type="button" role="radio" aria-checked={form.joinMode === 'join'} className={form.joinMode === 'join' ? 'active' : ''} onClick={() => update('joinMode', 'join')}>Join with an invite code</button>
          </div>}
          {!inviteOnly && form.joinMode === 'create' ? <Field label="Organisation name" required help="You become its administrator and can invite colleagues.">{props => <input {...props} value={form.organizationName} onChange={e => update('organizationName', e.target.value)} maxLength={200}/>}</Field>
            : <Field label="Invite code" required help="Issued by your organisation's administrator for this email address.">{props => <input {...props} value={form.inviteCode} onChange={e => update('inviteCode', e.target.value)} maxLength={200}/>}</Field>}
        </>}
        <Button type="submit" variant="primary" loading={busy} icon={ArrowRight} className="full">{mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Update password'}</Button>
        <p className="auth-switch">{mode === 'login' ? <>New to TradeGrid? <a href="#/register">Create an account</a> · <a href="#/reset">Have a reset token?</a></> : <>Already registered? <a href="#/login">Sign in</a></>}</p>
        {mode === 'login' && <p className="auth-switch">Forgotten your password? Ask your organisation's administrator for a reset token from Team &amp; access.</p>}
        {(operator?.name || operator?.supportEmail) && <p className="auth-switch">{operator.name && <>Operated by {operator.name}. </>}{operator.supportEmail && <>Help: <a href={`mailto:${operator.supportEmail}`}>{operator.supportEmail}</a></>}</p>}
      </form>
    </main>
  </div>
}
