import { useEffect, useState } from 'react'
import { Package, FileWarning, ClipboardCheck, BadgeCheck, CalendarClock, Plus, ArrowRight, AlertTriangle } from 'lucide-react'
import { api } from '../api.js'
import { useAuth, navigate } from '../App.jsx'
import { PageHead, Panel, Button, Badge, Notice, LoadingState, ErrorState, EmptyState, fmtDate, fmtDateTime } from '../components/ui.jsx'
import { ShipmentTable } from './ShipmentsPage.jsx'

export default function DashboardPage() {
  const { auth, can } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = () => { setError(null); api.get('/api/dashboard').then(setData).catch(setError) }
  useEffect(load, [])
  if (error) return <ErrorState error={error} retry={load}/>
  if (!data) return <LoadingState label="Loading your workspace…"/>
  const m = data.metrics
  const today = new Intl.DateTimeFormat('en-MY', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
  return <>
    <PageHead eyebrow={today} title={`Welcome back, ${auth.user.name.split(' ')[0]}`} description="Every number below is derived from the records stored for your organisation." actions={can('shipments.write') && <Button variant="primary" icon={Plus} onClick={() => navigate('/shipments/new')}>New shipment</Button>}/>
    {data.setup?.profileMissing?.length > 0 && <Notice tone="info" title="Finish setting up your company">{can('org.settings') ? <>Add your {data.setup.profileMissing.join(' and ')} in <a href="#/settings">Company settings</a> once, and every new shipment and document will carry them.</> : <>Your administrator has not yet added the company's {data.setup.profileMissing.join(' and ')} in Company settings, so you will need to type them on each shipment.</>}</Notice>}
    <section className="stat-grid">
      <Stat icon={Package} label="Active shipments" value={m.active} hint={`${m.total} total · ${m.archived} archived`} onClick={() => navigate('/shipments')}/>
      <Stat icon={FileWarning} label="Drafts" value={m.draft} hint={`${m.missingInformation} with information missing`} onClick={() => navigate('/shipments?status=draft')} tone={m.missingInformation ? 'warning' : ''}/>
      <Stat icon={ClipboardCheck} label="Awaiting internal review" value={m.awaitingReview} hint={`${m.changesRequested} with changes requested`} onClick={() => navigate('/shipments?status=ready_for_review')} tone={m.awaitingReview ? 'info' : ''}/>
      <Stat icon={BadgeCheck} label="Document packages approved" value={m.approved} hint="Internal approval, not customs clearance" onClick={() => navigate('/shipments?status=approved')} tone={m.approved ? 'success' : ''}/>
    </section>
    <div className="dashboard-grid">
      <Panel title="Recent shipments" subtitle="Most recently updated" actions={<Button variant="ghost" size="small" onClick={() => navigate('/shipments')}>View all <ArrowRight size={14}/></Button>}>
        {data.recent.length ? <ShipmentTable shipments={data.recent} compact/> : <EmptyState title="No shipments yet" action={can('shipments.write') && <Button variant="primary" onClick={() => navigate('/shipments/new')}>Create your first shipment</Button>}>Create a shipment to start preparing documents and requirements.</EmptyState>}
      </Panel>
      <div className="dashboard-side">
        <Panel title="Outstanding actions" subtitle="Requirements that still need information or evidence">
          {data.outstanding.length ? <ul className="action-list">{data.outstanding.slice(0, 8).map((item, i) => <li key={i}><a href={`#/shipments/${item.shipmentId}/requirements`}><b>{item.reference}</b><span>{item.title}</span></a><Badge status={item.status} label={item.statusLabel}/></li>)}</ul> : <p className="muted">Nothing outstanding on active drafts.</p>}
        </Panel>
        <Panel title="Upcoming departures" subtitle="Next 30 days">
          {data.upcomingDepartures.length ? <ul className="action-list">{data.upcomingDepartures.map(s => <li key={s.id}><a href={`#/shipments/${s.id}`}><b>{s.reference}</b><span>{s.shipment.destinationCountry} · {s.shipment.mode}</span></a><span className="date"><CalendarClock size={14} aria-hidden="true"/>{fmtDate(s.shipment.departureDate)}</span></li>)}</ul> : <p className="muted">No planned departures in the next 30 days.</p>}
        </Panel>
        {data.expiring.length > 0 && <Panel title="Expiring supporting records" tone="warning">
          <ul className="action-list">{data.expiring.map((item, i) => <li key={i}><a href={`#/shipments/${item.shipmentId}/requirements`}><b>{item.reference}</b><span>{item.title}</span></a><span className="date"><AlertTriangle size={14} aria-hidden="true"/>{item.expired ? 'Expired' : 'Expires'} {fmtDate(item.expiresOn)}</span></li>)}</ul>
        </Panel>}
      </div>
    </div>
    <Panel title="Recent activity" subtitle="From the append-only audit log">
      {data.recentActivity.length ? <ul className="activity-list">{data.recentActivity.map(event => <li key={event.id}><span className="activity-time">{fmtDateTime(event.createdAt)}</span><span className="activity-actor">{event.actor?.name || 'System'}</span><span className="activity-action">{describe(event)}</span></li>)}</ul> : <p className="muted">No activity recorded yet.</p>}
    </Panel>
  </>
}

function Stat({ icon: Icon, label, value, hint, onClick, tone }) {
  return <button type="button" className={`stat ${tone || ''}`} onClick={onClick}><span className="stat-icon"><Icon size={20} aria-hidden="true"/></span><span className="stat-body"><span className="stat-label">{label}</span><b>{value}</b><small>{hint}</small></span></button>
}

export function describe(event) {
  const m = event.metadata || {}
  const map = {
    'shipment.created': `created shipment ${m.reference || ''}`, 'shipment.updated': `updated a shipment (revision ${m.revision ?? ''})${m.materialChange ? ` — material change: ${m.summary}` : ''}`, 'shipment.material_change': `material change moved status from ${m.previousStatus} to ${m.newStatus}`,
    'shipment.duplicated': `duplicated ${m.sourceReference || 'a shipment'}`, 'shipment.archived': 'archived a shipment', 'shipment.restored': 'restored a shipment', 'shipment.evaluated': `evaluated requirements against ${m.rulesetVersion}`,
    'shipment.submitted_for_review': 'submitted a shipment for internal review', 'shipment.withdrawn': 'withdrew a shipment from review', 'review.approved': 'approved the document package (internal)', 'review.changes_requested': 'requested changes',
    'evidence.submitted': `recorded evidence for ${m.ruleId}`, 'evidence.verify': `verified evidence for ${m.ruleId}`, 'evidence.reject': `rejected evidence for ${m.ruleId}`, 'evidence.not_applicable': `marked ${m.ruleId} not applicable`, 'evidence.reopen': `reopened ${m.ruleId}`,
    'evidence.attachment_added': `attached ${m.name || 'a file'}`, 'evidence.attachment_removed': `removed attachment ${m.name || ''}`, 'evidence.attachment_downloaded': 'downloaded an attachment',
    'document.generated': `generated ${m.type} v${m.version} (draft)`, 'document.finalized': `finalised ${m.type} v${m.version}`, 'document.downloaded': `downloaded ${m.type} v${m.version}`, 'document.package_downloaded': 'downloaded the document package',
    'user.registered': 'joined the organisation', 'user.signed_in': 'signed in', 'invite.created': `invited ${m.email} as ${m.role}`, 'invite.revoked': 'revoked an invite', 'membership.updated': `changed a member to ${m.role}${m.active === false ? ' (deactivated)' : ''}`,
    'organization.created': 'created the organisation', 'organization.profile_updated': 'updated company settings', 'user.password_changed': 'changed their password', 'user.password_reset_issued': 'issued a password reset', 'user.password_reset_issued_by_operator': 'issued a password reset from the server command line', 'organization.data_exported': 'downloaded the organisation data export', 'shipment.imported_from_prototype': `imported prototype shipment ${m.legacyId}`
  }
  return map[event.action] || event.action
}
