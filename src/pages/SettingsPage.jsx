import { useEffect, useState } from 'react'
import { Save, KeyRound, Download } from 'lucide-react'
import { api } from '../api.js'
import { useAuth, useNotices, useReference, useUnsavedGuard } from '../App.jsx'
import { PageHead, Panel, Button, Field, Notice, LoadingState, ErrorState } from '../components/ui.jsx'

export default function SettingsPage() {
  const { auth, can, refresh, setAuth } = useAuth()
  const notices = useNotices()
  const reference = useReference()
  const [profile, setProfile] = useState(null)
  const [baseline, setBaseline] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '' })
  const [pwBusy, setPwBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const exportData = async () => {
    setExporting(true)
    try { await api.download('/api/org/export', `tradegrid-export-${new Date().toISOString().slice(0, 10)}.json`); notices.success('Export downloaded.') } catch (cause) { notices.error(cause.message) } finally { setExporting(false) }
  }
  const load = () => api.get('/api/org/profile').then(p => { const value = { organizationName: p.organization.name, exporter: p.exporter, preferences: p.preferences }; setProfile(value); setBaseline(JSON.stringify(value)) }).catch(setError)
  useEffect(() => { load() }, [])
  const dirty = profile && JSON.stringify(profile) !== baseline
  useUnsavedGuard(Boolean(dirty), 'settings')
  if (error) return <ErrorState error={error} retry={load}/>
  if (!profile) return <LoadingState/>
  const editable = can('org.settings')
  const update = (group, key, value) => setProfile(current => (group ? { ...current, [group]: { ...current[group], [key]: value } } : { ...current, [key]: value }))
  const save = async () => { setSaving(true); try { const saved = await api.put('/api/org/profile', profile); const value = { organizationName: saved.organization.name, exporter: saved.exporter, preferences: saved.preferences }; setProfile(value); setBaseline(JSON.stringify(value)); notices.success('Company settings saved.'); refresh() } catch (cause) { notices.error(cause.message) } finally { setSaving(false) } }
  const changePassword = async event => { event.preventDefault(); setPwBusy(true); try { await api.post('/api/auth/change-password', password); notices.success('Password changed. Please sign in again.'); setAuth(null) } catch (cause) { notices.error(cause.message) } finally { setPwBusy(false) } }

  return <>
    <PageHead eyebrow="Organisation" title="Company settings" description="Reusable exporter details pre-fill every new shipment. Document preferences control numbering and standard notes."/>
    {!editable && <Notice tone="info">Only administrators can change company settings. You can view them.</Notice>}
    <Panel title="Exporter details" subtitle="Used as the exporter on new shipments and on documents.">
      <fieldset disabled={!editable || saving} className="fieldset"><div className="form-grid">
        <Field label="Organisation name" required>{p => <input {...p} value={profile.organizationName} onChange={e => update(null, 'organizationName', e.target.value)} maxLength={200}/>}</Field>
        <Field label="Legal company name on documents">{p => <input {...p} value={profile.exporter.companyName || ''} onChange={e => update('exporter', 'companyName', e.target.value)} maxLength={200}/>}</Field>
        <Field label="Business registration number (SSM)">{p => <input {...p} value={profile.exporter.registrationNumber || ''} onChange={e => update('exporter', 'registrationNumber', e.target.value)} maxLength={200}/>}</Field>
        <Field label="Country">{p => <input {...p} value="Malaysia" readOnly/>}</Field>
        <Field label="Address" wide>{p => <textarea {...p} rows={2} value={profile.exporter.address || ''} onChange={e => update('exporter', 'address', e.target.value)} maxLength={1000}/>}</Field>
        <Field label="Contact person">{p => <input {...p} value={profile.exporter.contactPerson || ''} onChange={e => update('exporter', 'contactPerson', e.target.value)} maxLength={200}/>}</Field>
        <Field label="Email">{p => <input {...p} type="email" value={profile.exporter.email || ''} onChange={e => update('exporter', 'email', e.target.value)} maxLength={200}/>}</Field>
        <Field label="Telephone">{p => <input {...p} type="tel" value={profile.exporter.phone || ''} onChange={e => update('exporter', 'phone', e.target.value)} maxLength={200}/>}</Field>
      </div></fieldset>
    </Panel>
    <Panel title="Document preferences">
      <fieldset disabled={!editable || saving} className="fieldset"><div className="form-grid">
        <Field label="Shipment reference prefix" help="Uppercase letters/digits, e.g. TG → TG-2026-0001">{p => <input {...p} value={profile.preferences.referencePrefix} onChange={e => update('preferences', 'referencePrefix', e.target.value.toUpperCase())} maxLength={10}/>}</Field>
        <Field label="Invoice number prefix">{p => <input {...p} value={profile.preferences.invoicePrefix} onChange={e => update('preferences', 'invoicePrefix', e.target.value.toUpperCase())} maxLength={10}/>}</Field>
        <Field label="Default currency">{p => <select {...p} value={profile.preferences.defaultCurrency} onChange={e => update('preferences', 'defaultCurrency', e.target.value)}>{(reference?.currencies || []).map(c => <option key={c}>{c}</option>)}</select>}</Field>
        <Field label="Default trade term">{p => <select {...p} value={profile.preferences.defaultIncoterm} onChange={e => update('preferences', 'defaultIncoterm', e.target.value)}>{Object.keys(reference?.incoterms || {}).map(c => <option key={c}>{c}</option>)}</select>}</Field>
        <Field label="Default transport mode">{p => <select {...p} value={profile.preferences.defaultMode} onChange={e => update('preferences', 'defaultMode', e.target.value)}>{(reference?.modes || []).map(c => <option key={c}>{c}</option>)}</select>}</Field>
        <Field label="Standard note on commercial invoices" wide>{p => <textarea {...p} rows={2} value={profile.preferences.invoiceNotes} onChange={e => update('preferences', 'invoiceNotes', e.target.value)} maxLength={1000}/>}</Field>
        <Field label="Standard note on packing lists" wide>{p => <textarea {...p} rows={2} value={profile.preferences.packingNotes} onChange={e => update('preferences', 'packingNotes', e.target.value)} maxLength={1000}/>}</Field>
      </div></fieldset>
      {editable && <footer className="form-actions"><span className="muted">{dirty ? 'Unsaved changes' : 'No unsaved changes'}</span><Button variant="primary" icon={Save} loading={saving} disabled={!dirty} onClick={save}>Save settings</Button></footer>}
    </Panel>
    {can('org.settings') && <Panel title="Your organisation's data" subtitle="Everything stored for this organisation, as one JSON file you can keep or take elsewhere.">
      <p className="muted">Includes company settings, members, shipments, requirement evaluations, evidence records, review decisions and the audit log. Attachments and generated PDFs are listed with their checksums; download the files themselves from each shipment. Passwords are never included. The export is recorded in the audit log.</p>
      <Button variant="ghost" icon={Download} loading={exporting} onClick={exportData}>Download organisation data</Button>
    </Panel>}
    <Panel title="Your account" subtitle={`${auth.user.name} · ${auth.user.email}`}>
      <form onSubmit={changePassword} className="form-grid">
        <Field label="Current password" required>{p => <input {...p} type="password" autoComplete="current-password" value={password.currentPassword} onChange={e => setPassword(c => ({ ...c, currentPassword: e.target.value }))}/>}</Field>
        <Field label="New password" required help="At least 10 characters. You will be signed out of all sessions.">{p => <input {...p} type="password" autoComplete="new-password" value={password.newPassword} onChange={e => setPassword(c => ({ ...c, newPassword: e.target.value }))}/>}</Field>
        <div className="field wide"><Button type="submit" variant="ghost" icon={KeyRound} loading={pwBusy}>Change password</Button></div>
      </form>
    </Panel>
  </>
}
