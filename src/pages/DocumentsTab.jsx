import { useEffect, useState } from 'react'
import { FileText, Package, FileCheck2, Download, Eye, Lock, FolderArchive } from 'lucide-react'
import { api, newIdempotencyKey } from '../api.js'
import { useAuth, useNotices } from '../App.jsx'
import { Button, Badge, Notice, LoadingState, fmtDateTime, fmtBytes } from '../components/ui.jsx'
import { InvoicePreview, PackingPreview } from '../components/DocumentPreview.jsx'

const TYPES = [['commercial-invoice', 'Commercial invoice', FileText], ['packing-list', 'Packing list', Package], ['shipment-summary', 'Shipment summary', FileCheck2]]

export default function DocumentsTab({ shipment, reload }) {
  const { can } = useAuth()
  const notices = useNotices()
  const [tab, setTab] = useState('commercial-invoice')
  const [render, setRender] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  useEffect(() => { api.get(`/api/shipments/${shipment.id}/documents/render`).then(setRender).catch(setError) }, [shipment.id, shipment.revision])
  const generate = async (type, finalize) => {
    setBusy(`${type}-${finalize}`); setError(null)
    try {
      const doc = await api.post(`/api/shipments/${shipment.id}/documents`, { type, finalize }, { idempotencyKey: newIdempotencyKey() })
      notices.success(`${doc.label} v${doc.version} ${finalize ? 'finalised' : 'generated as a draft'}.`)
      await reload()
    } catch (cause) { setError(cause) } finally { setBusy('') }
  }
  const open = async doc => { try { await api.openInNewTab(`/api/documents/${doc.id}/pdf?inline=1`) } catch (cause) { setError(cause) } }
  const download = async doc => { try { await api.download(`/api/documents/${doc.id}/pdf`, `${shipment.reference}-${doc.type}-v${doc.version}.pdf`) } catch (cause) { setError(cause) } }
  const pack = async () => { setBusy('package'); try { await api.download(`/api/shipments/${shipment.id}/documents/package`, `${shipment.reference}-package.zip`); notices.success('Document package downloaded.'); await reload() } catch (cause) { setError(cause) } finally { setBusy('') } }
  const locked = shipment.status === 'archived'
  const missing = shipment.information.missingCount
  const byType = type => shipment.documents.filter(d => d.type === type)
  const latestFinal = type => byType(type).find(d => d.state === 'final' && !d.superseded)

  return <div className="documents-layout">
    <aside className="documents-side">
      <Notice tone="info" title="Preparation only">Drafts can be generated any time. Finalising requires complete information and locks the version; a material change marks it as superseded.</Notice>
      {error && <Notice tone="danger" onClose={() => setError(null)}>{error.message}{error.fields?.length ? ` (${error.fields.length} field${error.fields.length === 1 ? '' : 's'}: ${error.fields.slice(0, 3).map(f => f.path).join(', ')}${error.fields.length > 3 ? '…' : ''})` : ''}</Notice>}
      {TYPES.map(([type, label, Icon]) => { const final = latestFinal(type); const versions = byType(type); return <section key={type} className={`document-card ${tab === type ? 'active' : ''}`}>
        <button type="button" className="document-card-head" onClick={() => setTab(type)} aria-pressed={tab === type}><Icon size={20} aria-hidden="true"/><span><b>{label}</b><small>{final ? `Final v${final.version} · rev ${final.sourceMaterialRevision}` : versions.length ? `${versions.length} draft${versions.length === 1 ? '' : 's'}, not finalised` : 'Not generated yet'}</small></span>{final ? <Badge status="final" label="Final"/> : versions.some(d => d.superseded && d.state === 'final') ? <Badge status="superseded" label="Superseded"/> : null}</button>
        {can('documents.generate') && !locked && <div className="document-card-actions">
          <Button size="small" variant="ghost" loading={busy === `${type}-false`} onClick={() => generate(type, false)}>Generate draft PDF</Button>
          {type !== 'shipment-summary' && can('documents.finalize') && <Button size="small" variant="primary" icon={Lock} loading={busy === `${type}-true`} disabled={missing > 0 || Boolean(final)} title={missing ? `${missing} required field(s) missing` : final ? 'Already final at this revision' : ''} onClick={() => generate(type, true)}>Finalise</Button>}
          {type === 'shipment-summary' && <span className="muted">Summary documents are always drafts.</span>}
        </div>}
        {versions.length > 0 && <ul className="version-list">{versions.map(doc => <li key={doc.id}><span><b>v{doc.version}</b> <Badge status={doc.state === 'final' ? (doc.superseded ? 'superseded' : 'final') : 'draft'} label={doc.state === 'final' ? (doc.superseded ? 'final · superseded' : 'final') : 'draft'}/></span><small>{fmtDateTime(doc.generatedAt)} · {doc.generatedBy?.name} · rev {doc.sourceRevision} · {fmtBytes(doc.size)}</small><span className="version-actions"><button type="button" className="icon-btn" aria-label={`Preview v${doc.version}`} title="Open PDF" onClick={() => open(doc)}><Eye size={15}/></button><button type="button" className="icon-btn" aria-label={`Download v${doc.version}`} title="Download PDF" onClick={() => download(doc)}><Download size={15}/></button></span></li>)}</ul>}
      </section> })}
      <section className="document-card">
        <div className="document-card-head static"><FolderArchive size={20} aria-hidden="true"/><span><b>Document package</b><small>ZIP of the latest final invoice and packing list at the current revision, plus a manifest.</small></span></div>
        <div className="document-card-actions"><Button size="small" variant="primary" icon={Download} loading={busy === 'package'} disabled={!latestFinal('commercial-invoice') || !latestFinal('packing-list')} onClick={pack}>Download package</Button>{shipment.status !== 'approved' && <span className="muted">Internal approval is recorded separately in Review & history.</span>}</div>
      </section>
    </aside>
    <div className="paper-wrap" aria-live="polite">
      {!render ? <LoadingState label="Preparing preview…"/> : tab === 'commercial-invoice' ? <InvoicePreview shipment={render.shipment} organizationName={render.organizationName} preferences={render.preferences}/> : tab === 'packing-list' ? <PackingPreview shipment={render.shipment} organizationName={render.organizationName} preferences={render.preferences}/> : <SummaryPreview shipment={render.shipment} organizationName={render.organizationName}/>}
      <span className="paper-note">Screen preview of the current record. Generated PDFs carry the version, state, timestamp and source revision; multipage tables paginate automatically.</span>
    </div>
  </div>
}

function SummaryPreview({ shipment, organizationName }) {
  return <article className="paper">
    <div className="paper-top"><div className="document-brand">{organizationName}<small>SHIPMENT SUMMARY · PREPARED WITH TRADEGRID</small></div><div><h2>SHIPMENT SUMMARY</h2><span>{shipment.readiness.label.toUpperCase()}</span></div></div>
    <div className="paper-meta"><div><small>SHIPMENT</small><b>{shipment.reference}</b></div><div><small>STATUS</small><b>{shipment.statusLabel}</b></div><div><small>RULESET</small><b>{shipment.evaluation?.rulesetVersion || '—'}</b></div></div>
    <table className="paper-table"><thead><tr><th scope="col">REQUIREMENT</th><th scope="col">APPLICABILITY</th><th scope="col">EVIDENCE</th><th scope="col">REFERENCE</th></tr></thead><tbody>{shipment.requirements.map(r => <tr key={r.ruleId}><td><b>{r.title}</b><span>{r.reason}</span></td><td>{r.applicability.replace('_', ' ')}</td><td>{r.evidence?.statusLabel || 'Not assessed'}</td><td>{r.evidence?.referenceNumber || '—'}{r.evidence?.expiresOn ? ` (exp. ${r.evidence.expiresOn})` : ''}</td></tr>)}</tbody></table>
    <p className="document-note">Evidence statuses reflect what users recorded and what an internal reviewer verified. They are not confirmation by any government authority.</p>
  </article>
}
