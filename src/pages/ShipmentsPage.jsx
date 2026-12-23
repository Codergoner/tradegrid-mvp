import { useEffect, useState } from 'react'
import { Plane, Ship, Truck, PackageCheck, Search, Plus, Copy, Archive, ArchiveRestore, Eye } from 'lucide-react'
import { api, qs, newIdempotencyKey } from '../api.js'
import { useAuth, useNotices, useReference, navigate } from '../App.jsx'
import { PageHead, Panel, Button, Badge, LoadingState, ErrorState, EmptyState, Pagination, ConfirmDialog, fmtDate, fmtMoney } from '../components/ui.jsx'

const MODE_ICON = { Air: Plane, Sea: Ship, Land: Truck, Courier: PackageCheck }

export default function ShipmentsPage({ query }) {
  const { can } = useAuth()
  const notices = useNotices()
  const reference = useReference()
  const [filters, setFilters] = useState({ q: query.get('q') || '', status: query.get('status') || '', destination: '', mode: '', from: '', to: '', archived: query.get('status') === 'archived' ? '1' : '' })
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = () => { setLoading(true); setError(null); api.get(`/api/shipments${qs({ ...filters, page, pageSize: 15 })}`).then(setData).catch(setError).finally(() => setLoading(false)) }
  useEffect(load, [filters, page]) // eslint-disable-line react-hooks/exhaustive-deps
  const update = (key, value) => { setPage(1); setFilters(current => ({ ...current, [key]: value })) }

  const duplicate = async shipment => {
    setBusy(true)
    try { const created = await api.post(`/api/shipments/${shipment.id}/duplicate`, {}, { idempotencyKey: newIdempotencyKey() }); notices.success(`Created ${created.reference} as a copy of ${shipment.reference}. Evidence, documents and approvals were not copied.`); navigate(`/shipments/${created.id}`) } catch (cause) { notices.error(cause.message) } finally { setBusy(false); setConfirm(null) }
  }
  const archive = async shipment => {
    setBusy(true)
    try { await api.post(`/api/shipments/${shipment.id}/${shipment.status === 'archived' ? 'restore' : 'archive'}`); notices.success(`${shipment.reference} ${shipment.status === 'archived' ? 'restored' : 'archived'}.`); load() } catch (cause) { notices.error(cause.message) } finally { setBusy(false); setConfirm(null) }
  }
  const destinations = reference ? [...new Set([...Object.keys(reference.destinationCoverage), ...reference.countries])] : []

  return <>
    <PageHead eyebrow="Shipment records" title="Shipments" description="Search, filter and manage every export shipment in your organisation." actions={can('shipments.write') && <Button variant="primary" icon={Plus} onClick={() => navigate('/shipments/new')}>New shipment</Button>}/>
    <Panel>
      <div className="filters">
        <label className="search"><Search size={16} aria-hidden="true"/><input value={filters.q} onChange={e => update('q', e.target.value)} placeholder="Search reference, invoice, buyer…" aria-label="Search shipments"/></label>
        <select value={filters.status} onChange={e => update('status', e.target.value)} aria-label="Filter by status"><option value="">All active statuses</option>{reference && Object.entries(reference.shipmentStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <select value={filters.destination} onChange={e => update('destination', e.target.value)} aria-label="Filter by destination"><option value="">All destinations</option>{destinations.map(c => <option key={c} value={c}>{c}</option>)}</select>
        <select value={filters.mode} onChange={e => update('mode', e.target.value)} aria-label="Filter by transport mode"><option value="">All modes</option>{(reference?.modes || []).map(m => <option key={m} value={m}>{m}</option>)}</select>
        <label className="date-filter"><span>Departs from</span><input type="date" value={filters.from} onChange={e => update('from', e.target.value)}/></label>
        <label className="date-filter"><span>to</span><input type="date" value={filters.to} onChange={e => update('to', e.target.value)}/></label>
      </div>
      {error ? <ErrorState error={error} retry={load}/> : loading && !data ? <LoadingState label="Loading shipments…"/> : !data.items.length ? <EmptyState title={filters.q || filters.status || filters.destination || filters.mode || filters.from ? 'No shipments match these filters' : 'No shipments yet'} action={can('shipments.write') && !filters.q && <Button variant="primary" onClick={() => navigate('/shipments/new')}>Create a shipment</Button>}>{filters.q ? 'Try a different search term or clear the filters.' : 'Shipments you create appear here with their readiness status.'}</EmptyState>
        : <>
          <div className={loading ? 'dimmed' : ''}><ShipmentTable shipments={data.items} actions={s => <div className="row-actions">
            <Button variant="ghost" size="small" icon={Eye} onClick={() => navigate(`/shipments/${s.id}`)}>Open</Button>
            {can('shipments.write') && s.status !== 'archived' && <Button variant="ghost" size="small" icon={Copy} onClick={() => setConfirm({ type: 'duplicate', shipment: s })} aria-label={`Duplicate ${s.reference}`}>Duplicate</Button>}
            {can('shipments.archive') && <Button variant="ghost" size="small" icon={s.status === 'archived' ? ArchiveRestore : Archive} onClick={() => setConfirm({ type: 'archive', shipment: s })} aria-label={`${s.status === 'archived' ? 'Restore' : 'Archive'} ${s.reference}`}>{s.status === 'archived' ? 'Restore' : 'Archive'}</Button>}
          </div>}/></div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={setPage}/>
        </>}
    </Panel>
    <ConfirmDialog open={confirm?.type === 'duplicate'} title={`Duplicate ${confirm?.shipment?.reference}?`} confirmLabel="Duplicate" busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => duplicate(confirm.shipment)}>A new draft with new identifiers is created from the parties, route and product lines. Evidence, documents, approvals and HS confirmations are reset.</ConfirmDialog>
    <ConfirmDialog open={confirm?.type === 'archive'} title={`${confirm?.shipment?.status === 'archived' ? 'Restore' : 'Archive'} ${confirm?.shipment?.reference}?`} confirmLabel={confirm?.shipment?.status === 'archived' ? 'Restore' : 'Archive'} busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => archive(confirm.shipment)}>{confirm?.shipment?.status === 'archived' ? 'The shipment returns to draft status and becomes editable again.' : 'Archived shipments are read-only and hidden from the default list. Nothing is deleted and the audit history is kept.'}</ConfirmDialog>
  </>
}

export function ShipmentTable({ shipments, actions, compact }) {
  return <div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Shipment</th><th scope="col">Destination</th><th scope="col">Mode</th><th scope="col">Goods value</th><th scope="col">Information</th><th scope="col">Status</th>{actions && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
    <tbody>{shipments.map(s => { const Mode = MODE_ICON[s.shipment.mode] || Truck; return <tr key={s.id}>
      <td><a className="row-title" href={`#/shipments/${s.id}`}><b>{s.reference}</b><small>{s.buyer.companyName || 'Buyer not entered'}</small></a></td>
      <td><b>{s.shipment.destinationCountry || '—'}</b><small>Departs {fmtDate(s.shipment.departureDate)}</small></td>
      <td><span className="mode"><Mode size={15} aria-hidden="true"/>{s.shipment.mode || '—'}</span></td>
      <td><b>{fmtMoney(s.totals.goods, s.shipment.currency)}</b><small>{s.products.length} line{s.products.length === 1 ? '' : 's'} · {Number.isFinite(s.totals.packages) ? s.totals.packages : '—'} pkg</small></td>
      <td>{s.information.complete ? <Badge status="verified" label="Complete"/> : <Badge status="information_missing" label={`${s.information.missingCount} missing`}/>}</td>
      <td><Badge status={s.status} label={s.statusLabel}/></td>
      {actions && <td>{actions(s)}</td>}
    </tr> })}</tbody></table></div>
}
