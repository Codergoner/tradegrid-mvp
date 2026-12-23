import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { PageHead, Notice, LoadingState } from '../components/ui.jsx'
import CustomsWorkspace from '../CustomsWorkspace.jsx'
import Billing from '../Billing.jsx'
import { navigate } from '../App.jsx'

// Adapter: the customs worksheet was written against the prototype record shape.
const toLegacy = s => ({ id: s.reference, invoiceNumber: s.invoiceNumber, exporter: s.exporter, buyer: s.buyer, shipment: s.shipment, products: s.products.map(p => ({ ...p, cartonCount: p.packageCount })) })

export default function ToolsPage({ tool }) {
  const [shipments, setShipments] = useState(null)
  useEffect(() => { if (tool === 'customs') api.get('/api/shipments?pageSize=100').then(r => setShipments(r.items.map(toLegacy))).catch(() => setShipments([])) }, [tool])
  if (tool === 'billing') return <><PageHead eyebrow="Tools" title="Plans" description="Stripe-hosted payment links configured by the operator. Nothing is charged by TradeGrid itself."/><Billing go={page => navigate(page === 'dashboard' ? '/dashboard' : `/${page}`)}/></>
  return <>
    <PageHead eyebrow="Tools" title="Customs worksheet" description="Prototype worksheet for K2 and importer-handoff preparation."/>
    <Notice tone="warning" title="Private, in-tab tool">This worksheet keeps its draft only in this browser tab and is not part of the shipment record, evidence or review workflow. Use Save draft file to keep a copy. It does not submit anything to Customs.</Notice>
    {shipments === null ? <LoadingState/> : <CustomsWorkspace shipments={shipments} initialShipment={shipments[0] || null}/>}
  </>
}
