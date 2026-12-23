import { useEffect, useState } from 'react'
import { UserPlus, KeyRound, Copy, Trash2 } from 'lucide-react'
import { api } from '../api.js'
import { useAuth, useNotices } from '../App.jsx'
import { PageHead, Panel, Button, Badge, Field, Notice, LoadingState, ErrorState, fmtDateTime } from '../components/ui.jsx'
import { ROLE_LABELS } from '../../shared/reference.js'

const ROLE_HELP = { admin: 'Everything, including settings and members.', operations: 'Create and edit shipments, record evidence, generate documents, submit for review.', reviewer: 'Verify evidence and approve or request changes. Cannot edit shipment data.', readonly: 'View shipments, documents and history.' }

export default function TeamPage() {
  const { auth, can } = useAuth()
  const notices = useNotices()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [invite, setInvite] = useState({ email: '', role: 'operations' })
  const [issued, setIssued] = useState(null)
  const [busy, setBusy] = useState('')
  const load = () => api.get('/api/org/members').then(setData).catch(setError)
  useEffect(() => { load() }, [])
  if (error) return <ErrorState error={error} retry={load}/>
  if (!data) return <LoadingState/>
  const manage = can('org.members')
  const run = async (label, fn, success) => { setBusy(label); try { const result = await fn(); if (success) notices.success(success); await load(); return result } catch (cause) { notices.error(cause.message) } finally { setBusy('') } }
  const copy = text => navigator.clipboard?.writeText(text).then(() => notices.success('Copied to clipboard.')).catch(() => {})

  return <>
    <PageHead eyebrow="Organisation" title="Team & access" description="Roles are enforced on the server for every request. Invites and reset tokens are shown once here; no email is sent by TradeGrid."/>
    <div className="team-layout">
      <Panel title="Members">
        <div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Member</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Joined</th>{manage && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead><tbody>
          {data.members.map(m => <tr key={m.userId}><td><b>{m.name}</b><small>{m.email}{m.userId === auth.user.id ? ' (you)' : ''}</small></td>
            <td>{manage ? <select aria-label={`Role for ${m.name}`} value={m.role} disabled={busy === m.userId} onChange={e => run(m.userId, () => api.patch(`/api/org/members/${m.userId}`, { role: e.target.value }), `${m.name} is now ${ROLE_LABELS[e.target.value]}.`)}>{Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : <Badge status={m.role} label={ROLE_LABELS[m.role]}/>}</td>
            <td>{m.active ? <Badge status="verified" label="Active"/> : <Badge status="rejected" label="Deactivated"/>}</td><td>{fmtDateTime(m.joinedAt)}</td>
            {manage && <td><div className="row-actions">
              <Button size="small" variant="ghost" disabled={m.userId === auth.user.id || busy === m.userId} onClick={() => run(m.userId, () => api.patch(`/api/org/members/${m.userId}`, { active: !m.active }), m.active ? `${m.name} deactivated.` : `${m.name} reactivated.`)}>{m.active ? 'Deactivate' : 'Reactivate'}</Button>
              <Button size="small" variant="ghost" icon={KeyRound} disabled={busy === m.userId} onClick={async () => { const result = await run(m.userId, () => api.post(`/api/org/members/${m.userId}/password-reset`)); if (result) setIssued({ kind: 'reset', ...result }) }}>Reset password</Button>
            </div></td>}
          </tr>)}
        </tbody></table></div>
        {Object.entries(ROLE_HELP).map(([role, text]) => <p key={role} className="role-help"><Badge status={role} label={ROLE_LABELS[role]}/> {text}</p>)}
      </Panel>
      {manage && <div>
        <Panel title="Invite a colleague" subtitle="The invite code is valid for 7 days and bound to the email address.">
          {issued && <Notice tone="success" title={issued.kind === 'reset' ? `Password reset token for ${issued.email}` : `Invite code for ${issued.email}`} onClose={() => setIssued(null)} actions={<Button size="small" variant="ghost" icon={Copy} onClick={() => copy(issued.code || issued.token)}>Copy</Button>}>
            <code className="token">{issued.code || issued.token}</code>
            <div>{issued.kind === 'reset' ? 'Give this token to the member; they use it at Sign in → "Have a reset token?". It expires in 1 hour.' : `Share this code with your colleague. They register at the sign-in page with "Join with an invite code". Expires ${fmtDateTime(issued.expiresAt)}.`}</div>
          </Notice>}
          <form className="form-grid" onSubmit={async event => { event.preventDefault(); const result = await run('invite', () => api.post('/api/org/invites', invite)); if (result) { setIssued({ kind: 'invite', ...result }); setInvite({ email: '', role: 'operations' }) } }}>
            <Field label="Email" required>{p => <input {...p} type="email" value={invite.email} onChange={e => setInvite(c => ({ ...c, email: e.target.value }))} maxLength={200}/>}</Field>
            <Field label="Role" required>{p => <select {...p} value={invite.role} onChange={e => setInvite(c => ({ ...c, role: e.target.value }))}>{Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
            <div className="field wide"><Button type="submit" variant="primary" icon={UserPlus} loading={busy === 'invite'}>Create invite</Button></div>
          </form>
        </Panel>
        {data.invites.length > 0 && <Panel title="Pending invites">
          <ul className="invite-list">{data.invites.filter(i => !i.acceptedAt).map(i => <li key={i.id}><div><b>{i.email}</b><small>{ROLE_LABELS[i.role]} · {i.expired ? 'expired' : `expires ${fmtDateTime(i.expiresAt)}`}</small></div><button type="button" className="icon-btn" aria-label={`Revoke invite for ${i.email}`} onClick={() => run(i.id, () => api.delete(`/api/org/invites/${i.id}`), 'Invite revoked.')}><Trash2 size={15}/></button></li>)}</ul>
        </Panel>}
      </div>}
    </div>
  </>
}
