import { useCallback, useEffect, useState } from 'react'
import { LayoutList, Building2, Package, ClipboardCheck, FileText, History, Save, Copy, Archive, ArchiveRestore, Send, Undo2, RefreshCw, CircleHelp } from 'lucide-react'
import { api, newIdempotencyKey } from '../api.js'
import { useAuth, useNotices, navigate, useUnsavedGuard, confirmLeave } from '../App.jsx'
import { PageHead, Panel, Button, Badge, Notice, Tabs, LoadingState, ErrorState, ConfirmDialog, fmtDate, fmtDateTime, fmtMoney, fmtNumber } from '../components/ui.jsx'
import { useShipmentDraft, PartiesRouteForm, ProductsForm } from './ShipmentForm.jsx'
import RequirementsTab from './RequirementsTab.jsx'
import DocumentsTab from './DocumentsTab.jsx'
import ReviewTab from './ReviewTab.jsx'

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutList }, { id: 'parties', label: 'Parties & route', icon: Building2 }, { id: 'products', label: 'Product lines', icon: Package },
  { id: 'requirements', label: 'Requirements & evidence', icon: ClipboardCheck }, { id: 'documents', label: 'Documents', icon: FileText }, { id: 'review', label: 'Review & history', icon: History }
]

export default function ShipmentWorkspace({ id, tab, onContext, openAssistant }) {
  const { can } = useAuth()
  const notices = useNotices()
  const [shipment, setShipment] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null)
  const load = useCallback(() => api.get(`/api/shipments/${id}`).then(s => { setShipment(s); setError(null); onContext?.(s) }).catch(setError), [id, onContext])
  useEffect(() => { setShipment(null); load() }, [load])
  useEffect(() => () => onContext?.(null), [onContext])
  if (error) return <ErrorState error={error} retry={load}/>
  if (!shipment) return <LoadingState label="Loading shipment…"/>
  const readOnly = shipment.status === 'archived' || !can('shipments.write')
  const setTab = next => { if (confirmLeave()) navigate(`/shipments/${id}/${next}`) }
  const act = async (label, fn, successText) => { setBusy(label); try { const result = await fn(); if (result) setShipment(result); if (successText) notices.success(successText); await load() } catch (cause) { notices.error(cause.message + (cause.extra?.readiness?.blockingForSubmission?.length ? ` Blocking: ${cause.extra.readiness.blockingForSubmission.map(b => b.title).join('; ')}.` : '')) } finally { setBusy(''); setConfirm(null) } }
  const counts = { requirements: shipment.requirements.filter(r => !r.advisory && r.applicability !== 'not_applicable' && !['verified', 'not_applicable'].includes(r.evidence?.status)).length, documents: shipment.documents.filter(d => d.state === 'final' && !d.superseded).length }

  return <>
    <PageHead eyebrow={`Shipment · revision ${shipment.revision} · material revision ${shipment.materialRevision}`} title={shipment.reference} description={`${shipment.buyer.companyName || 'Buyer not entered'} · ${shipment.shipment.originCountry} → ${shipment.shipment.destinationCountry || '—'} · ${shipment.shipment.mode || '—'} · ${shipment.shipment.incoterm || '—'}`}
      actions={<div className="head-actions">
        <Badge status={shipment.status} label={shipment.statusLabel}/>
        <Button variant="ghost" size="small" icon={CircleHelp} onClick={openAssistant}>Explain</Button>
        {can('shipments.write') && shipment.status !== 'archived' && <Button variant="ghost" size="small" icon={Copy} onClick={() => setConfirm('duplicate')}>Duplicate</Button>}
        {can('shipments.archive') && <Button variant="ghost" size="small" icon={shipment.status === 'archived' ? ArchiveRestore : Archive} onClick={() => setConfirm('archive')}>{shipment.status === 'archived' ? 'Restore' : 'Archive'}</Button>}
      </div>}>
      <div className="readiness-strip">
        <ReadinessPill ok={shipment.readiness.information.complete} label="Information" detail={shipment.readiness.information.complete ? 'complete' : `${shipment.readiness.information.missing} missing`} onClick={() => setTab(shipment.readiness.information.missing && shipment.information.issues[0]?.step === 'products' ? 'products' : 'parties')}/>
        <ReadinessPill ok={shipment.readiness.internalDocuments.complete} label="Internal documents" detail={shipment.readiness.internalDocuments.complete ? 'finalised' : 'not finalised'} onClick={() => setTab('documents')}/>
        <ReadinessPill ok={counts.requirements === 0} label="Requirements" detail={counts.requirements === 0 ? 'all verified / n.a.' : `${counts.requirements} open`} warn={shipment.readiness.requirements.unresolvedUnknown > 0} onClick={() => setTab('requirements')}/>
        <ReadinessPill ok={shipment.status === 'approved'} label="Internal review" detail={shipment.readiness.label} onClick={() => setTab('review')}/>
      </div>
    </PageHead>
    {shipment.status === 'archived' && <Notice tone="warning" title="This shipment is archived">It is read-only. Restore it to make changes.</Notice>}
    {shipment.status === 'changes_requested' && <Notice tone="warning" title="Changes requested by a reviewer">{shipment.decisions.find(d => d.decision === 'changes_requested')?.comment}</Notice>}
    {shipment.evaluation && !shipment.evaluation.current && <Notice tone="warning" title="Requirement evaluation is out of date" actions={<Button size="small" variant="ghost" icon={RefreshCw} loading={busy === 'evaluate'} onClick={() => act('evaluate', () => api.post(`/api/shipments/${id}/evaluate`), 'Requirements re-evaluated.')}>Re-evaluate now</Button>}>The last evaluation used ruleset {shipment.evaluation.rulesetVersion} at material revision {shipment.evaluation.materialRevision}. Current: {shipment.currentRuleset.version}, revision {shipment.materialRevision}.</Notice>}
    <Tabs tabs={TABS.map(t => ({ ...t, count: t.id === 'requirements' ? counts.requirements : t.id === 'documents' ? counts.documents : undefined }))} current={tab} onChange={setTab}/>
    {tab === 'overview' && <Overview shipment={shipment} setTab={setTab} can={can} busy={busy} act={act}/>}
    {tab === 'parties' && <EditTab key={`parties-${shipment.revision}`} shipment={shipment} section="parties-route" readOnly={readOnly} onSaved={s => { setShipment(s); onContext?.(s) }} notices={notices}/>}
    {tab === 'products' && <EditTab key={`products-${shipment.revision}`} shipment={shipment} section="products" readOnly={readOnly} onSaved={s => { setShipment(s); onContext?.(s) }} notices={notices}/>}
    {tab === 'requirements' && <RequirementsTab shipment={shipment} reload={load} readOnly={shipment.status === 'archived'}/>}
    {tab === 'documents' && <DocumentsTab shipment={shipment} reload={load}/>}
    {tab === 'review' && <ReviewTab shipment={shipment} reload={load} act={act} busy={busy}/>}
    <ConfirmDialog open={confirm === 'duplicate'} title={`Duplicate ${shipment.reference}?`} confirmLabel="Duplicate" busy={busy === 'duplicate'} onCancel={() => setConfirm(null)} onConfirm={() => act('duplicate', async () => { const created = await api.post(`/api/shipments/${id}/duplicate`, {}, { idempotencyKey: newIdempotencyKey() }); navigate(`/shipments/${created.id}`); return null }, 'Copy created with new identifiers. Evidence, documents and approvals were not copied.')}>A new draft is created from the parties, route and product lines. Evidence, documents, approvals and HS confirmations are reset.</ConfirmDialog>
    <ConfirmDialog open={confirm === 'archive'} title={`${shipment.status === 'archived' ? 'Restore' : 'Archive'} ${shipment.reference}?`} confirmLabel={shipment.status === 'archived' ? 'Restore' : 'Archive'} busy={busy === 'archive'} onCancel={() => setConfirm(null)} onConfirm={() => act('archive', () => api.post(`/api/shipments/${id}/${shipment.status === 'archived' ? 'restore' : 'archive'}`), shipment.status === 'archived' ? 'Shipment restored.' : 'Shipment archived.')}>{shipment.status === 'archived' ? 'The shipment returns to draft and becomes editable.' : 'Archived shipments are read-only and hidden from the default list. Nothing is deleted.'}</ConfirmDialog>
  </>
}

function ReadinessPill({ ok, warn, label, detail, onClick }) {
  return <button type="button" className={`readiness-pill ${ok ? 'ok' : warn ? 'warn' : ''}`} onClick={onClick}><span className="pill-mark" aria-hidden="true">{ok ? '✓' : warn ? '?' : '○'}</span><span><small>{label}</small><b>{detail}</b></span></button>
}

function Overview({ shipment, setTab, can, busy, act }) {
  const s = shipment.shipment
  const unknown = shipment.requirements.filter(r => r.applicability === 'unknown' && !r.advisory)
  return <div className="overview-grid">
    <Panel title="Status and next step">
      <dl className="facts">
        <div><dt>Status</dt><dd><Badge status={shipment.status} label={shipment.statusLabel}/></dd></div>
        <div><dt>Readiness</dt><dd>{shipment.readiness.label}</dd></div>
        <div><dt>Ruleset</dt><dd>{shipment.evaluation ? `${shipment.evaluation.rulesetVersion} (evaluated ${fmtDateTime(shipment.evaluation.evaluatedAt)})` : 'Not evaluated'}</dd></div>
        <div><dt>Coverage</dt><dd>{shipment.evaluation?.coverage ? <><Badge status={shipment.evaluation.coverage.tier}/> <span className="muted">{shipment.evaluation.coverage.note}</span></> : '—'}</dd></div>
        <div><dt>Created</dt><dd>{fmtDateTime(shipment.createdAt)} by {shipment.createdBy?.name}</dd></div>
        <div><dt>Last updated</dt><dd>{fmtDateTime(shipment.updatedAt)} by {shipment.updatedBy?.name}</dd></div>
      </dl>
      {shipment.evaluation?.changes?.length > 0 && <Notice tone="info" title="What changed in the last evaluation"><ul className="plain-list">{shipment.evaluation.changes.map((c, i) => <li key={i}>{c.message}</li>)}</ul></Notice>}
      {unknown.length > 0 && <Notice tone="warning" title={`${unknown.length} requirement${unknown.length === 1 ? '' : 's'} cannot be determined yet`}>{unknown.slice(0, 6).map(r => r.title).join('; ')}{unknown.length > 6 ? `; and ${unknown.length - 6} more` : ''}. Enter the HS codes and answer the screening questions, or ask a reviewer to decide. <button type="button" className="link-button" onClick={() => setTab('requirements')}>Open requirements</button></Notice>}
      <div className="next-steps">
        {!shipment.readiness.information.complete && <p>→ Complete the {shipment.readiness.information.missing} missing field{shipment.readiness.information.missing === 1 ? '' : 's'}: <button type="button" className="link-button" onClick={() => setTab('parties')}>parties & route</button> / <button type="button" className="link-button" onClick={() => setTab('products')}>product lines</button>.</p>}
        {!shipment.readiness.internalDocuments.complete && <p>→ Finalise the commercial invoice and packing list in <button type="button" className="link-button" onClick={() => setTab('documents')}>Documents</button>.</p>}
        {shipment.readiness.blockingForSubmission.length > 0 && <p>→ Record evidence for: {shipment.readiness.blockingForSubmission.map(b => b.title).join('; ')} (<button type="button" className="link-button" onClick={() => setTab('requirements')}>Requirements</button>).</p>}
        {shipment.readiness.canSubmit && can('shipments.submit') && <p>→ Ready: <Button size="small" variant="primary" icon={Send} loading={busy === 'submit'} onClick={() => act('submit', () => api.post(`/api/shipments/${shipment.id}/submit`, {}, { idempotencyKey: newIdempotencyKey() }), 'Submitted for internal review.')}>Submit for internal review</Button></p>}
        {shipment.status === 'ready_for_review' && can('shipments.submit') && <p>→ Awaiting a reviewer. <Button size="small" variant="ghost" icon={Undo2} loading={busy === 'withdraw'} onClick={() => act('withdraw', () => api.post(`/api/shipments/${shipment.id}/withdraw`), 'Withdrawn from review.')}>Withdraw</Button></p>}
        {shipment.status === 'ready_for_review' && can('review.decide') && <p>→ A reviewer decision is needed: open <button type="button" className="link-button" onClick={() => setTab('review')}>Review & history</button>.</p>}
        {shipment.status === 'approved' && <p>→ The internal document package is approved. Download it from <button type="button" className="link-button" onClick={() => setTab('documents')}>Documents</button>. Editing parties, goods or route will invalidate the approval.</p>}
      </div>
    </Panel>
    <Panel title="Shipment at a glance">
      <dl className="facts">
        <div><dt>Exporter</dt><dd>{shipment.exporter.companyName || '—'}<small>{shipment.exporter.registrationNumber}</small></dd></div>
        <div><dt>Buyer</dt><dd>{shipment.buyer.companyName || '—'}<small>{shipment.buyer.country}</small></dd></div>
        <div><dt>Consignee</dt><dd>{shipment.consignee?.sameAsBuyer === false ? shipment.consignee.companyName : 'Same as buyer'}</dd></div>
        <div><dt>Route</dt><dd>{s.originCountry} → {s.destinationCountry || '—'}<small>{[s.departurePoint, s.arrivalPoint].filter(Boolean).join(' → ')}</small></dd></div>
        <div><dt>Mode / term</dt><dd>{s.mode || '—'} · {s.incoterm || '—'} {s.namedPlace}</dd></div>
        <div><dt>Dates</dt><dd>{fmtDate(s.departureDate)} → {fmtDate(s.arrivalDate)}</dd></div>
        <div><dt>Invoice</dt><dd>{shipment.invoiceNumber} · {fmtMoney(shipment.totals.invoice, s.currency)}<small>{shipment.products.length} line{shipment.products.length === 1 ? '' : 's'} · goods {fmtMoney(shipment.totals.goods, s.currency)} · charges {fmtMoney(shipment.totals.charges, s.currency)}</small></dd></div>
        <div><dt>Packing</dt><dd>{fmtNumber(shipment.totals.packages)} packages · {fmtNumber(shipment.totals.net)} / {fmtNumber(shipment.totals.gross)} kg</dd></div>
        <div><dt>Category</dt><dd>{s.productCategory} {s.preferentialTariff && <Badge status="applies" label={`${s.originClaim || 'ATIGA'} claim`}/>}</dd></div>
      </dl>
    </Panel>
  </div>
}

function EditTab({ shipment, section, readOnly, onSaved, notices }) {
  const form = useShipmentDraft(shipment)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(null)
  const [saveError, setSaveError] = useState(null)
  useUnsavedGuard(form.dirty, `edit-${section}`)
  const save = async () => {
    if (form.structuralCount) { setSaveError({ message: 'Some fields contain invalid values. Fix the highlighted fields first.' }); form.setShowCompleteness(false); return }
    setSaving(true); setSaveError(null); setConflict(null)
    try {
      const saved = await api.put(`/api/shipments/${shipment.id}`, { ...form.draft, revision: shipment.revision })
      form.reset(saved); onSaved(saved)
      notices.success(saved.materialRevision > shipment.materialRevision ? `Saved. Material details changed, so verified evidence returned to pending review and any approval was superseded (material revision ${saved.materialRevision}).` : 'Saved.')
    } catch (cause) { if (cause.status === 409 && cause.extra?.currentRevision) setConflict(cause); else { form.applyServerError(cause); setSaveError(cause) } } finally { setSaving(false) }
  }
  const materialWarning = ['approved', 'ready_for_review'].includes(shipment.status)
  return <Panel title={section === 'products' ? 'Product lines' : 'Parties and route'} subtitle={readOnly ? 'Read-only for your role or because the shipment is archived.' : 'Changes are saved as a new revision. Material changes invalidate verified evidence and approvals.'}>
    {materialWarning && !readOnly && <Notice tone="warning" title={`This shipment is ${shipment.statusLabel.toLowerCase()}`}>Changing parties, goods, charges or routing will move it back to draft and supersede the current review.</Notice>}
    {conflict && <Notice tone="danger" title="Someone else saved this shipment first" actions={<Button size="small" variant="ghost" onClick={() => { form.reset(conflict.extra.current); onSaved({ ...shipment, ...conflict.extra.current }); setConflict(null) }}>Load their version (discard my edits)</Button>}>{conflict.message}</Notice>}
    {saveError && <Notice tone="danger" title="Not saved" onClose={() => setSaveError(null)}>{saveError.message} Your edits are still here.</Notice>}
    <fieldset disabled={readOnly || saving} className="fieldset">
      {section === 'products' ? <ProductsForm form={form}/> : <PartiesRouteForm form={form} section="all"/>}
    </fieldset>
    {!readOnly && <footer className="form-actions sticky">
      <span className="muted">{form.dirty ? 'Unsaved changes' : 'No unsaved changes'}{form.completenessCount ? ` · ${form.completenessCount} required field${form.completenessCount === 1 ? '' : 's'} empty` : ''} <button type="button" className="link-button" onClick={() => form.setShowCompleteness(v => !v)}>{form.showCompleteness ? 'Hide' : 'Show'} missing</button></span>
      <div className="form-actions-right"><Button variant="ghost" disabled={!form.dirty || saving} onClick={() => form.reset(shipment)}>Discard</Button><Button variant="primary" icon={Save} loading={saving} disabled={!form.dirty} onClick={save}>Save changes</Button></div>
    </footer>}
  </Panel>
}
