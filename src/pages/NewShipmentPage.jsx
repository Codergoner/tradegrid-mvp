import { useEffect, useState } from 'react'
import { Building2, MapPin, Package, Check, ArrowLeft, ArrowRight, Save } from 'lucide-react'
import { api, newIdempotencyKey } from '../api.js'
import { useNotices, navigate, useUnsavedGuard } from '../App.jsx'
import { PageHead, Panel, Button, Notice, LoadingState } from '../components/ui.jsx'
import { useShipmentDraft, PartiesRouteForm, ProductsForm } from './ShipmentForm.jsx'
import { emptyShipment } from '../../shared/shipment.js'

const STEPS = [
  { id: 'parties', title: 'Parties', icon: Building2, description: 'Who is exporting, who is buying, and who receives the goods.' },
  { id: 'route', title: 'Route and terms', icon: MapPin, description: 'Destination, transport mode, trade term, dates and screening answers.' },
  { id: 'products', title: 'Product lines', icon: Package, description: 'Every product line with HS code, quantities, prices, packages and weights.' }
]

export default function NewShipmentPage() {
  const notices = useNotices()
  const [initial, setInitial] = useState(null)
  useEffect(() => { api.get('/api/org/profile').then(profile => { const base = emptyShipment(); base.exporter = { ...base.exporter, ...profile.exporter, country: 'Malaysia' }; base.shipment.currency = profile.preferences.defaultCurrency || base.shipment.currency; base.shipment.incoterm = profile.preferences.defaultIncoterm || base.shipment.incoterm; base.shipment.mode = profile.preferences.defaultMode || base.shipment.mode; setInitial(base) }).catch(() => setInitial(emptyShipment())) }, [])
  if (!initial) return <LoadingState label="Preparing the form…"/>
  return <Wizard initial={initial} notices={notices}/>
}

function Wizard({ initial, notices }) {
  const form = useShipmentDraft(initial)
  const [step, setStep] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [key] = useState(newIdempotencyKey)
  useUnsavedGuard(form.dirty && !saving, 'new-shipment')
  const current = STEPS[step]
  const stepIssues = form.issues.filter(i => i.step === current.id || (current.id === 'parties' && ['exporter', 'buyer'].includes(i.step)))
  const structuralHere = stepIssues.filter(i => i.kind === 'structural')

  const save = async () => {
    if (form.structuralCount) { setSaveError({ message: 'Some fields contain invalid values. Fix the highlighted fields first.' }); return }
    setSaving(true); setSaveError(null)
    try {
      const created = await api.post('/api/shipments', form.draft, { idempotencyKey: key })
      form.reset(created)
      notices.success(`Shipment ${created.reference} saved as a draft. ${created.information.complete ? 'All required information is present.' : `${created.information.missingCount} required field(s) can be completed later.`}`)
      setTimeout(() => navigate(`/shipments/${created.id}`), 0)
    } catch (cause) { form.applyServerError(cause); setSaveError(cause); setSaving(false) }
  }

  return <>
    <PageHead eyebrow="New shipment" title="Create shipment" description="Drafts can be saved at any point and completed later. Required fields only block review and document finalisation."/>
    <nav className="stepper" aria-label="Form steps">{STEPS.map((s, index) => { const Icon = s.icon; const bad = form.issues.some(i => (i.step === s.id || (s.id === 'parties' && ['exporter', 'buyer'].includes(i.step))) && i.kind === 'structural'); return <button type="button" key={s.id} className={`${index === step ? 'current' : ''} ${bad ? 'invalid' : ''}`} aria-current={index === step ? 'step' : undefined} onClick={() => setStep(index)}><span className="step-icon"><Icon size={16} aria-hidden="true"/></span><span><small>Step {index + 1}</small><b>{s.title}</b></span></button> })}</nav>
    <Panel title={current.title} subtitle={current.description}>
      {structuralHere.length > 0 && <Notice tone="danger" title={`Fix ${structuralHere.length} field${structuralHere.length === 1 ? '' : 's'} on this step`}>{structuralHere[0].label}</Notice>}
      {saveError && <Notice tone="danger" title="The shipment was not saved" onClose={() => setSaveError(null)}>{saveError.message} Everything you entered is still here.</Notice>}
      <fieldset disabled={saving} className="fieldset">
        {current.id === 'parties' && <PartiesRouteForm form={form} section="parties"/>}
        {current.id === 'route' && <PartiesRouteForm form={form} section="route"/>}
        {current.id === 'products' && <ProductsForm form={form}/>}
      </fieldset>
      <footer className="form-actions">
        <Button variant="ghost" icon={ArrowLeft} disabled={step === 0 || saving} onClick={() => setStep(step - 1)}>Back</Button>
        <span className="muted">{form.completenessCount ? `${form.completenessCount} required field${form.completenessCount === 1 ? '' : 's'} still empty` : 'All required fields entered'}<button type="button" className="link-button" onClick={() => form.setShowCompleteness(v => !v)}>{form.showCompleteness ? 'Hide' : 'Show'} missing fields</button></span>
        <div className="form-actions-right">
          <Button variant="ghost" icon={Save} loading={saving} onClick={save}>Save draft</Button>
          {step < STEPS.length - 1 ? <Button variant="primary" icon={ArrowRight} disabled={saving} onClick={() => setStep(step + 1)}>Continue</Button> : <Button variant="primary" icon={Check} loading={saving} onClick={save}>Save shipment</Button>}
        </div>
      </footer>
    </Panel>
  </>
}
