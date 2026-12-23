import { useState } from 'react'
import { ExternalLink, Paperclip, Upload, Trash2, Check, X, MinusCircle, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react'
import { api } from '../api.js'
import { useAuth, useNotices, useReference } from '../App.jsx'
import { Button, Badge, Notice, Field, fmtDate, fmtDateTime, fmtBytes } from '../components/ui.jsx'

const CATEGORY_LABELS = { customs: 'Customs', strategic: 'Strategic trade and security', commodity: 'Commodity boards', agriculture: 'Plants, animals and food', health: 'Health products and chemicals', environment: 'Environment', resources: 'Minerals and energy', culture: 'Heritage and biological resources', transport: 'Transport and packaging', origin: 'Origin', fiscal: 'Tax, duties and finance', destination: 'Destination country' }
const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, info: 3 }

export default function RequirementsTab({ shipment, reload, readOnly }) {
  const { can } = useAuth()
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  if (!shipment.evaluation) return <Notice tone="warning">This shipment has not been evaluated yet.</Notice>
  const text = query.trim().toLowerCase()
  const visible = shipment.requirements
    .filter(r => (!category || r.category === category) && (!text || `${r.title} ${r.ruleId} ${r.scope} ${r.source?.agency || ''} ${r.source?.law || ''}`.toLowerCase().includes(text)))
    .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9))
  const gated = visible.filter(r => !r.advisory)
  const groups = [
    ['Applies', gated.filter(r => r.applicability === 'applies'), 'Record evidence for each of these; a reviewer then verifies it.'],
    ['Cannot be determined — review required', gated.filter(r => r.applicability === 'unknown'), 'Answer the screening question or complete the missing input. A reviewer can also decide and record the reason.'],
    ['Continuing obligations', visible.filter(r => r.advisory && r.applicability !== 'not_applicable'), 'Obligations that continue after the goods leave. Shown for information; they do not block approval.'],
    ['Not applicable', visible.filter(r => r.applicability === 'not_applicable'), 'The engine found no trigger for these in the shipment data.']
  ]
  const categories = [...new Set(shipment.requirements.map(r => r.category).filter(Boolean))]
  const waitingForHs = gated.filter(r => r.applicability === 'unknown' && r.missing.length > 0 && r.missing.every(path => /hsCode$/.test(path))).length
  return <>
    <Notice tone="info" title={`Evaluated against ruleset ${shipment.evaluation.rulesetVersion} (reviewed ${fmtDate(shipment.currentRuleset.reviewed)})`}>
      {shipment.requirements.length} rules were checked. Applicability is decided by deterministic rules from the shipment data. Evidence statuses record what your team reported and what an internal reviewer verified. Nothing here is confirmation by a government authority.
      {shipment.evaluation.coverage?.tier === 'unsupported' && <> <b>Destination coverage limitation:</b> {shipment.evaluation.coverage.note}</>}
    </Notice>
    {waitingForHs > 0 && <Notice tone="warning" title={`${waitingForHs} rule${waitingForHs === 1 ? '' : 's'} cannot be assessed until every product line has an HS code`}>Most licensing regimes are identified from the HS code. Enter the missing codes under Product lines and these rules will resolve on the next evaluation.</Notice>}
    <div className="requirement-filters">
      <label>Area<select value={category} onChange={e => setCategory(e.target.value)}><option value="">All areas ({shipment.requirements.length})</option>{categories.map(c => <option key={c} value={c}>{CATEGORY_LABELS[c] || c} ({shipment.requirements.filter(r => r.category === c).length})</option>)}</select></label>
      <label>Search<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Rule, agency or Act"/></label>
    </div>
    {visible.length === 0 && <p className="muted">No rule matches this filter.</p>}
    {groups.map(([title, items, hint]) => items.length > 0 && <section key={title} className="requirement-group"><h2 className="group-title">{title} <em>{items.length}</em></h2><p className="muted group-hint">{hint}</p>{items.map(r => <Requirement key={r.ruleId} requirement={r} shipment={shipment} reload={reload} readOnly={readOnly} canSubmit={can('evidence.submit')} canReview={can('evidence.review')}/>)}</section>)}
  </>
}

function Requirement({ requirement: r, shipment, reload, readOnly, canSubmit, canReview }) {
  const [open, setOpen] = useState(r.applicability === 'applies' && !r.advisory && !['verified', 'not_applicable'].includes(r.evidence?.status))
  const e = r.evidence
  const spec = r.evidenceSpec || {}
  return <article className={`requirement ${r.applicability}`}>
    <header className="requirement-head" onClick={() => setOpen(o => !o)}>
      <div className="requirement-title"><Badge status={r.severity}/><div><h3>{r.title}</h3><small>{[...new Set([CATEGORY_LABELS[r.category] || r.jurisdiction, r.source?.agency || r.jurisdiction])].join(' · ')}</small>{!open && r.applicability !== 'not_applicable' && <small className="requirement-summary">{r.reason}</small>}</div></div>
      <div className="requirement-status"><Badge status={r.applicability}/>{e && <Badge status={e.status} label={e.statusLabel}/>}{r.advisory && <Badge status="info" label="Information only"/>}<button type="button" className="icon-btn" aria-label={open ? 'Collapse' : 'Expand'} aria-expanded={open}>{open ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}</button></div>
    </header>
    {open && <div className="requirement-body">
      <p className="requirement-reason"><b>Why:</b> {r.reason}</p>
      {r.missing.length > 0 && <Notice tone="warning" title="Information missing">{r.missing.join(', ')}</Notice>}
      {r.hints?.length > 0 && <Notice tone="info" title="Indicators from the shipment data">{r.hints.join(' ')}</Notice>}
      <dl className="facts compact">
        <div><dt>{r.advisory ? 'What to keep' : 'Evidence expected'}</dt><dd>{spec.label}</dd></div>
        <div><dt>Legal basis</dt><dd>{(r.sources?.length ? r.sources : [r.source]).filter(Boolean).map(source => <span className="source-line" key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.agency}: {source.title} <ExternalLink size={12} aria-hidden="true"/></a><small>{source.law}{source.verification && source.verification !== 'official' ? ` · ${source.verification === 'secondary' ? 'checked against a secondary source' : 'not independently verified'}` : ''} · reviewed {fmtDate(source.reviewed)}</small></span>)}{!r.sources?.length && !r.source ? <small>No official source has been reviewed for this destination. Confirm the requirements with the importer or a licensed customs broker.</small> : null}{r.effective ? <small>Effective {r.effective}</small> : null}</dd></div>
        <div><dt>Notes</dt><dd>{r.notes}</dd></div>
        <div><dt>Limitations</dt><dd className="muted">{r.limitations}</dd></div>
      </dl>
      {e && <EvidencePanel requirement={r} evidence={e} shipment={shipment} reload={reload} readOnly={readOnly} canSubmit={canSubmit} canReview={canReview}/>}
    </div>}
  </article>
}

function EvidencePanel({ requirement: r, evidence: e, shipment, reload, readOnly, canSubmit, canReview }) {
  const notices = useNotices()
  const reference = useReference()
  const derived = r.ruleId === 'MY-COMMERCIAL-DOCUMENTS'
  const [form, setForm] = useState({ reportedState: e.reportedState || 'not_started', referenceNumber: e.referenceNumber || '', issuedOn: e.issuedOn || '', expiresOn: e.expiresOn || '', note: e.submitterNote || '' })
  const [comment, setComment] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }))
  const run = async (label, fn, success) => { setBusy(label); setError(null); try { await fn(); if (success) notices.success(success); await reload() } catch (cause) { setError(cause) } finally { setBusy('') } }
  const base = `/api/shipments/${shipment.id}/evidence/${r.ruleId}`
  const upload = async event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; if (file.size > (reference?.limits?.uploadBytes || 5 * 1024 * 1024)) { setError({ message: 'Attachments must be 5 MB or smaller.' }); return } await run('upload', () => api.upload(`${base}/attachments`, file), `Attached ${file.name}.`) }
  const download = async attachment => { try { const link = await api.get(`/api/attachments/${attachment.id}/link`); await api.download(link.url, attachment.name) } catch (cause) { setError(cause) } }
  const locked = readOnly || e.status === 'verified'
  return <div className="evidence">
    <div className="evidence-meta">
      <div><small>Reported by</small><b>{e.submittedBy ? `${e.submittedBy.name} · ${fmtDateTime(e.submittedAt)}` : '—'}</b></div>
      <div><small>Reviewed by</small><b>{e.reviewedBy ? `${e.reviewedBy.name} · ${fmtDateTime(e.reviewedAt)}` : '—'}</b></div>
      <div><small>Reference</small><b>{e.referenceNumber || '—'}</b></div>
      <div><small>Issued / expires</small><b>{e.issuedOn ? fmtDate(e.issuedOn) : '—'} / {e.expiresOn ? fmtDate(e.expiresOn) : '—'}{e.expired && <Badge status="rejected" label="Expired"/>}</b></div>
    </div>
    {e.reviewerComment && <Notice tone={e.status === 'rejected' ? 'danger' : 'info'} title="Reviewer comment">{e.reviewerComment}</Notice>}
    {e.notApplicableReason && <Notice tone="info" title="Not applicable because">{e.notApplicableReason}</Notice>}
    {error && <Notice tone="danger" onClose={() => setError(null)}>{error.message}</Notice>}
    {derived ? <p className="muted">Derived automatically from the Documents tab: both the commercial invoice and the packing list must be finalised at the current material revision. A reviewer then verifies them.</p> : <>
      {canSubmit && !locked && <form className="evidence-form" onSubmit={event => { event.preventDefault(); run('submit', () => api.put(base, form), 'Evidence recorded and sent for review.') }}>
        <div className="form-grid">
          <Field label="What you report about the external step" help="Recorded as your report. Reviewer verification and government confirmation are separate.">{props => <select {...props} value={form.reportedState} onChange={ev => update('reportedState', ev.target.value)}>{Object.entries(reference?.reportedStateLabels || {}).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
          <Field label={r.evidenceSpec?.referenceLabel || 'Reference number'}>{props => <input {...props} value={form.referenceNumber} onChange={ev => update('referenceNumber', ev.target.value)} maxLength={200}/>}</Field>
          <Field label="Issued on">{props => <input {...props} type="date" value={form.issuedOn} onChange={ev => update('issuedOn', ev.target.value)}/>}</Field>
          {r.evidenceSpec?.expiry && <Field label="Expires on" help="Expired records block approval.">{props => <input {...props} type="date" value={form.expiresOn} onChange={ev => update('expiresOn', ev.target.value)}/>}</Field>}
          <Field label="Note for the reviewer" wide>{props => <textarea {...props} rows={2} value={form.note} onChange={ev => update('note', ev.target.value)} maxLength={2000}/>}</Field>
        </div>
        <div className="form-row"><Button type="submit" variant="primary" size="small" icon={Check} loading={busy === 'submit'}>Record evidence</Button><label className="btn ghost small"><Upload size={15} aria-hidden="true"/> Attach PDF / image<input type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" hidden onChange={upload} disabled={busy === 'upload'}/></label>{busy === 'upload' && <span className="muted">Uploading…</span>}</div>
      </form>}
      {canSubmit && e.status === 'verified' && !readOnly && <p className="muted">Verified evidence is locked. A reviewer can reopen it.</p>}
    </>}
    {e.attachments.length > 0 && <ul className="attachment-list">{e.attachments.map(a => <li key={a.id}><Paperclip size={14} aria-hidden="true"/><button type="button" className="link-button" onClick={() => download(a)}>{a.name}</button><small>{fmtBytes(a.size)} · {a.contentType} · {a.uploadedBy?.name} · {fmtDateTime(a.uploadedAt)}</small>{canSubmit && !locked && <button type="button" className="icon-btn" aria-label={`Remove ${a.name}`} onClick={() => run('remove', () => api.delete(`/api/attachments/${a.id}`), 'Attachment removed.')}><Trash2 size={14}/></button>}</li>)}</ul>}
    {canReview && !readOnly && <div className="reviewer-actions">
      <h4>Reviewer actions</h4>
      <div className="form-grid">
        <Field label="Comment (required to reject)">{props => <input {...props} value={comment} onChange={ev => setComment(ev.target.value)} maxLength={2000}/>}</Field>
        <Field label="Reason not applicable (required to mark n/a)">{props => <input {...props} value={reason} onChange={ev => setReason(ev.target.value)} maxLength={2000}/>}</Field>
      </div>
      <div className="form-row">
        {['evidence_uploaded', 'pending_review', 'rejected'].includes(e.status) && <Button size="small" variant="primary" icon={Check} loading={busy === 'verify'} onClick={() => run('verify', () => api.post(`${base}/review`, { action: 'verify', comment }), 'Evidence verified.')}>Verify</Button>}
        {!['verified', 'not_applicable'].includes(e.status) && <Button size="small" variant="danger" icon={X} loading={busy === 'reject'} onClick={() => run('reject', () => api.post(`${base}/review`, { action: 'reject', comment }), 'Evidence rejected.')}>Reject</Button>}
        {e.status !== 'not_applicable' && <Button size="small" variant="ghost" icon={MinusCircle} loading={busy === 'na'} onClick={() => run('na', () => api.post(`${base}/review`, { action: 'not_applicable', reason }), 'Marked not applicable.')}>Mark not applicable</Button>}
        {['verified', 'not_applicable', 'rejected'].includes(e.status) && <Button size="small" variant="ghost" icon={RotateCcw} loading={busy === 'reopen'} onClick={() => run('reopen', () => api.post(`${base}/review`, { action: 'reopen' }), 'Requirement reopened.')}>Reopen</Button>}
      </div>
    </div>}
  </div>
}
