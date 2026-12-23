import { useRef, useState } from 'react'
import { ClipboardCheck, Download, ExternalLink, FileUp, Plus, Trash2, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { countryProfiles, profileFor, customsSources, CUSTOMS_REVIEWED, newCustomsDraft, validateCustomsDraft, customsTotals, customsPackHtml } from '../shared/customs.js'

const steps = ['Parties', 'Goods & logistics', 'Customs checks', 'Origin preparation', 'Review & export']
const copy = x => JSON.parse(JSON.stringify(x))
function downloadFile(name, contents, type) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const a = document.createElement('a'); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function Field({ label, value, change, options, type='text', wide=false, help }) {
  return <label className={`extension-field ${wide?'span-two':''}`}><span>{label}</span>{options?<select value={value ?? ''} onChange={e=>change(e.target.value)}>{options.map(o=><option key={o} value={o}>{o || 'Select…'}</option>)}</select>:type==='textarea'?<textarea value={value ?? ''} onChange={e=>change(e.target.value)} rows={3}/>:<input type={type} value={value ?? ''} onChange={e=>change(e.target.value)} min={type==='number'?'0':undefined} step={type==='number'?'any':undefined}/>} {help&&<small>{help}</small>}</label>
}
function Tick({ checked, change, children }) { return <label className="extension-check"><input type="checkbox" checked={!!checked} onChange={e=>change(e.target.checked)}/><span>{children}</span></label> }

export default function CustomsWorkspace({ shipments, initialShipment }) {
  const [draft,setDraft] = useState(()=>newCustomsDraft(initialShipment)), [step,setStep] = useState(0), [message,setMessage] = useState(''), [sourceId,setSourceId] = useState(initialShipment?.id || '')
  const upload = useRef(null)
  const profile = profileFor(draft.shipment.destinationCountry)
  // A shipment may go somewhere the worksheet has no reviewed profile for; keep that country selectable so the form shows what the draft holds.
  const destinationOptions = countryProfiles[draft.shipment.destinationCountry] || !draft.shipment.destinationCountry ? Object.keys(countryProfiles) : [...Object.keys(countryProfiles), draft.shipment.destinationCountry]
  const issues = validateCustomsDraft(draft), totals=customsTotals(draft)
  const edit = (group, key, value) => {
    if(group==='shipment' && key==='destinationCountry') {
      setDraft(d=>({...d,shipment:{...d.shipment,destinationCountry:value},customs:{...d.customs,importerId:'',agentName:'',agentEmail:'',dischargePort:'',permitReview:'Not checked',permitAuthority:'',permitReferences:''},origin:{...d.origin,eligibilityReviewed:false},external:newCustomsDraft().external}))
      setMessage('Destination changed. Reconfirm the importing partner, destination permits and origin review for this route.')
    } else setDraft(d=>group?{...d,[group]:{...d[group],[key]:value}}:{...d,[key]:value})
  }
  const field = (group,key,label,options={}) => <Field key={`${group}.${key}`} label={label} value={group?draft[group][key]:draft[key]} change={v=>edit(group,key,v)} {...options}/>
  const productField = (p,i,key,label,options={}) => <Field key={key} label={label} value={p[key]} change={v=>setDraft(d=>({...d,products:d.products.map((x,j)=>j===i?{...x,[key]:v}:x)}))} {...options}/>
  const loadShipment = () => {
    if (!window.confirm('Replace this preparation draft with the selected shipment details? Download your draft first if you want to keep it.')) return
    setDraft(newCustomsDraft(shipments.find(s=>s.id===sourceId)));setStep(0);setMessage('Shipment details copied. Review every field before use.')
  }
  const importDraft = async e => {
    const file=e.target.files?.[0]; if(!file)return
    try {
      if(file.size>1000000)throw new Error('Choose a TradeGrid draft smaller than 1 MB.')
      const saved=JSON.parse(await file.text())
      if(saved.format!=='tradegrid-customs-v1'||!saved.draft||!Array.isArray(saved.draft.products)||saved.draft.products.length>100||!saved.draft.products.length)throw new Error('This is not a supported TradeGrid customs draft.')
      const d=saved.draft
      const base=newCustomsDraft()
      for(const group of ['exporter','buyer','shipment','customs','origin','external']) {
        if(!d[group]||typeof d[group]!=='object'||Array.isArray(d[group]))throw new Error('The draft is incomplete or invalid.')
        for(const value of Object.values(d[group]))if(!['string','number','boolean'].includes(typeof value))throw new Error('The draft contains an invalid field.')
        for(const [key,value] of Object.entries(base[group])) if(typeof value==='boolean' && key in d[group] && typeof d[group][key]!=='boolean')throw new Error('The draft contains an invalid confirmation field.')
        base[group]={...base[group],...d[group]}
      }
      for(const product of d.products)if(!product||typeof product!=='object'||Object.values(product).some(v=>!['string','number','boolean'].includes(typeof v)))throw new Error('The draft contains an invalid product.')
      if(!countryProfiles[d.shipment.destinationCountry]||d.shipment.originCountry!=='Malaysia')throw new Error('This draft’s route is outside the supported countries.')
      for(const key of ['reference','invoiceNumber','invoiceDate']){if(typeof d[key]!=='string')throw new Error('The draft references are invalid.');base[key]=d[key]}
      if(d.products.some(p=>typeof p.hsConfirmed!=='boolean'))throw new Error('The draft contains an invalid HS review confirmation.')
      base.products=d.products.map(p=>({...newCustomsDraft().products[0],...p}))
      if(!window.confirm('Replace the current preparation draft with this file?'))return
      setDraft(copy(base));setStep(4);setMessage('Draft imported. Review the information and current authority requirements.')
    } catch(error) {setMessage(error.message || 'This draft could not be imported.')} finally {e.target.value=''}
  }
  const exportPack = () => {downloadFile(`TradeGrid-${draft.reference.replace(/[^a-zA-Z0-9_-]/g,'')||'customs'}-preparation.html`,customsPackHtml(draft),'text/html');setMessage('Preparation pack downloaded. Open it in your browser and choose Print / Save as PDF. It has not been submitted to any authority.')}
  return <section className="trade-extension customs-page">
    <div className="extension-head"><div><span>MALAYSIA EXPORTS</span><h1>Customs & certification forms</h1><p>Prepare the information once. Hand it to the right authority or appointed agent.</p></div><ClipboardCheck size={32}/></div>
    <div className="extension-notice info"><FileUp size={23}/><div><b>Preparation workspace · no automatic government submission</b><p>Drafts stay in this open tab and are not saved to the shared demo. Download a draft to keep it or resume later. Prefilled example details must be replaced before use.</p></div></div>
    <div className="extension-toolbar"><label>Copy from shipment<select value={sourceId} onChange={e=>setSourceId(e.target.value)}><option value="">Blank preparation</option>{shipments.map(s=><option key={s.id} value={s.id}>{s.id} · {s.shipment.destinationCountry}</option>)}</select></label><button className="btn ghost" onClick={loadShipment}>Load details</button><button className="btn ghost" onClick={()=>upload.current.click()}><FileUp size={16}/> Import draft</button><input ref={upload} hidden type="file" accept=".json,application/json" onChange={importDraft}/><button className="btn soft" onClick={()=>{downloadFile('TradeGrid-customs-draft.json',JSON.stringify({format:'tradegrid-customs-v1',draft},null,2),'application/json');setMessage('Draft downloaded. Keep this file private; it contains your shipment information.')}}><Download size={16}/> Save draft file</button></div>
    {message&&<div className="extension-message" role="status">{message}<button aria-label="Dismiss message" onClick={()=>setMessage('')}>×</button></div>}
    <nav className="customs-steps" aria-label="Preparation steps">{steps.map((name,i)=><button key={name} className={step===i?'active':''} aria-current={step===i?'step':undefined} onClick={()=>setStep(i)}><span>{i+1}</span>{name}</button>)}</nav>
    <div className="customs-layout"><div className="extension-panel customs-form">
      <div className="extension-section-head"><span>STEP {step+1} OF 5</span><h2>{steps[step]}</h2></div>
      {step===0&&<div className="extension-grid">
        <h3 className="span-two">Malaysian exporter</h3>
        {field('exporter','companyName','Legal company name')}{field('exporter','registrationNumber','Company registration number')}{field('exporter','address','Registered address',{wide:true,type:'textarea'})}{field('exporter','email','Contact email',{type:'email'})}{field(null,'reference','Your shipment reference')}
        <h3 className="span-two">Buyer & importing partner</h3>
        {field('buyer','companyName','Buyer / consignee legal name')}{field('buyer','email','Buyer email',{type:'email'})}{field('buyer','address','Consignee address',{wide:true,type:'textarea'})}{field('customs','importerId',profile.importerId)}{field('customs','agentName','Responsible importer / customs agent')}{field('customs','agentEmail','Agent email (optional)',{type:'email'})}
      </div>}
      {step===1&&<>
        <div className="extension-grid">{field('shipment','destinationCountry','Destination country',{options:destinationOptions})}{field('shipment','mode','Transport mode',{options:['Air','Sea','Land','Courier']})}{field('shipment','currency','Invoice currency',{options:['MYR','USD','SGD','THB','IDR','VND','PHP','EUR']})}{field('shipment','incoterm','Agreed Incoterm',{options:['EXW','FCA','CPT','CIP','DAP','DPU','DDP','FAS','FOB','CFR','CIF']})}{field(null,'invoiceNumber','Commercial invoice number')}{field(null,'invoiceDate','Invoice date',{type:'date'})}{field('shipment','departureDate','Planned departure',{type:'date'})}{field('customs','loadingPort','Loading / Malaysian exit point')}{field('customs','dischargePort','Destination entry point')}{field('customs','carrier','Carrier / forwarder (if known)')}{field('customs','transportReference','Transport document reference (if issued)')}{field('customs','marks','Package marks (if applicable)')}{field('customs','freight','Freight charge — invoice currency',{type:'number'})}{field('customs','insurance','Insurance — invoice currency',{type:'number'})}</div>
        <div className="customs-products"><h3>Goods — {draft.products.length} line{draft.products.length!==1?'s':''}</h3>{draft.products.map((p,i)=><article className="customs-product" key={i}><div className="product-heading"><b>Product {i+1}</b><button className="icon-btn" disabled={draft.products.length===1} onClick={()=>setDraft(d=>({...d,products:d.products.filter((_,j)=>j!==i)}))} aria-label={`Remove product ${i+1}`}><Trash2 size={18}/></button></div><div className="extension-grid">{productField(p,i,'name','Product name')}{productField(p,i,'hsCode','Proposed HS / tariff code',{help:'6–10 digits; verify national tariff suffixes with the importer.'})}{productField(p,i,'description','Description, material / ingredients and intended use',{wide:true,type:'textarea'})}{productField(p,i,'countryOfOrigin','Country of manufacture / origin')}{productField(p,i,'unit','Quantity unit')}{productField(p,i,'quantity','Quantity',{type:'number'})}{productField(p,i,'unitPrice',`Unit value (${draft.shipment.currency})`,{type:'number'})}{productField(p,i,'netWeight','Total line net weight (kg)',{type:'number'})}{productField(p,i,'grossWeight','Total line gross weight (kg)',{type:'number'})}{productField(p,i,'cartonCount','Packages for this line',{type:'number'})}</div><Tick checked={p.hsConfirmed} change={v=>setDraft(d=>({...d,products:d.products.map((x,j)=>i===j?{...x,hsConfirmed:v}:x)}))}>I have reviewed this classification with the importer, agent or official tariff source.</Tick></article>)}<button className="btn soft" onClick={()=>setDraft(d=>({...d,products:[...d.products,...newCustomsDraft().products]}))}><Plus size={16}/> Add product</button><p className="muted">Each package should be counted once across product lines. Confirm the final packing allocation with your agent.</p></div>
      </>}
      {step===2&&<div className="extension-grid">
        <div className="form-guidance span-two"><h3>Malaysia K2 preparation</h3><p>The exporter or appointed agent must lodge the accurate electronic export declaration. This worksheet helps collect the information; it is not a K2 filing.</p><a href={customsSources.k2.url} target="_blank" rel="noopener noreferrer">Read Malaysian Customs guidance <ExternalLink size={14}/></a></div>
        <div className="span-two"><Tick checked={draft.customs.restrictionReviewed} change={v=>edit('customs','restrictionReviewed',v)}>Export prohibitions, restrictions and Strategic Trade Act applicability have been reviewed for the actual goods and end use.</Tick></div>
        <div className="form-guidance span-two"><h3>{profile.filing}</h3><p>{profile.responsibility}</p><p>{profile.checks}</p>{profile.checkUrl&&<a href={profile.checkUrl} target="_blank" rel="noopener noreferrer">Review destination product requirements <ExternalLink size={14}/></a>}</div>
        {field('customs','permitReview','Product-specific permit assessment',{options:['Not checked','Permits required','Confirmed not required']})}
        {draft.customs.permitReview==='Permits required'&&<>{field('customs','permitAuthority','Responsible authority / agencies')}{field('customs','permitReferences','Required permits, application references and open actions',{type:'textarea',wide:true})}</>}
        {field('customs','notes','Broker questions & supporting documents to obtain',{type:'textarea',wide:true,help:'Record invoice, packing list, transport documents and any applicable health, phytosanitary, safety or product permits. Requirements depend on the goods.'})}
      </div>}
      {step===3&&<div className="extension-grid"><div className="span-two"><Tick checked={draft.shipment.preferentialTariff} change={v=>edit('shipment','preferentialTariff',v)}>Prepare an ATIGA preferential tariff / e-Form D application.</Tick></div><div className="form-guidance span-two"><h3>Origin needs evidence</h3><p>Shipping from Malaysia does not automatically make goods Malaysian-origin. The actual product must meet the applicable origin rule. MITI handles Cost Analysis and preferential CO applications through its official process.</p><a href={customsSources.origin.url} target="_blank" rel="noopener noreferrer">MITI application guidance & ePCO access <ExternalLink size={14}/></a></div>
        {draft.shipment.preferentialTariff?<>{field('origin','manufacturer','Manufacturer legal name')}{field('origin','manufacturerAddress','Manufacturing address')}{field('origin','originRule','Applicable origin rule / criterion',{help:'Record the verified product-specific rule. TradeGrid does not select a qualifying rule.'})}{field('origin','costAnalysisReference','Cost Analysis reference / preparation notes')}{field('origin','evidence','Materials, production / cost evidence and supporting references',{type:'textarea',wide:true})}<div className="span-two"><Tick checked={draft.origin.eligibilityReviewed} change={v=>edit('origin','eligibilityReviewed',v)}>The applicable product-specific origin rule and supporting evidence have been reviewed.</Tick></div><div className="extension-notice span-two"><AlertTriangle size={22}/><p>A draft K2 is not acceptable as ordinary PCO supporting evidence. MITI requires endorsed K2 and K2 Chit; its pre-exportation process has separate follow-up requirements. This worksheet is not an issued Form D.</p></div></>:<p className="span-two muted">No ATIGA preference selected. Confirm whether the buyer or authorities separately need non-preferential origin evidence.</p>}
      </div>}
      {step===4&&<div className="customs-review">
        <div className={`extension-notice ${issues.length?'':'info'}`}>{issues.length?<AlertTriangle size={24}/>:<CheckCircle2 size={24}/>}<div><b>{issues.length?`${issues.length} preparation checks need attention`:'Preparation fields complete'}</b><p>{issues.length?'You can download an incomplete draft, with every outstanding check included.':'Ready for importer / agent review. This does not mean customs clearance or certification.'}</p></div></div>
        {issues.length>0&&<ul className="customs-issues">{issues.map((issue,i)=><li key={i}><button onClick={()=>setStep(issue.step)}>{issue.label}<span>Review</span></button></li>)}</ul>}
        <div className="pack-summary"><h3>Your preparation pack includes</h3><p>Malaysia K2 information worksheet</p><p>{profile.filing} — importer handoff</p><p>{draft.shipment.preferentialTariff?'ATIGA origin and Cost Analysis preparation':'Origin preference not requested'}</p><p>Outstanding checks, official sources and external filing record</p></div>
        <h3>External filing record</h3><p className="muted">Optional tracking only. Record information supplied by the authority or your agent. TradeGrid cannot verify these outcomes.</p>
        <div className="extension-grid">{field('external','status','Externally reported status',{options:['Not submitted','Submitted externally','Approval reported externally']})}{field('external','declarationReference','Authority declaration reference')}{field('external','originReference','Issued origin certificate reference (if applicable)')}{field('external','evidenceNote','Evidence references, dates and follow-up notes',{wide:true,type:'textarea'})}</div>
        <button className="btn primary full" onClick={exportPack}><Download size={18}/> Download preparation pack</button><p className="extension-footnote">Downloads a printable HTML document. Open it and use Print / Save as PDF. The pack includes all entered details and is not sent to a government authority.</p>
      </div>}
      <div className="customs-form-footer"><button className="btn ghost" disabled={step===0} onClick={()=>setStep(x=>x-1)}>Previous</button><span>Step {step+1} / 5</span><button className="btn primary" disabled={step===4} onClick={()=>setStep(x=>x+1)}>{step===3?'Review preparation':'Continue'}</button></div>
    </div><aside className="customs-aside"><div className="extension-panel"><span className="plan-tag">CURRENT ROUTE</span><h2>Malaysia <span className="route-divider">/</span> {draft.shipment.destinationCountry}</h2><p>{profile.authority}</p><dl><div><dt>Goods value</dt><dd>{draft.shipment.currency} {totals.value.toLocaleString('en-MY',{minimumFractionDigits:2,maximumFractionDigits:2})}</dd></div><div><dt>Gross weight</dt><dd>{totals.gross.toLocaleString()} kg</dd></div><div><dt>Packages</dt><dd>{totals.packages}</dd></div></dl>{profile.url&&<a href={profile.url} target="_blank" rel="noopener noreferrer">Official import guidance <ExternalLink size={15}/></a>}{profile.portal&&<a href={profile.portal} target="_blank" rel="noopener noreferrer">Official filing / portal route <ExternalLink size={15}/></a>}{profile.generic&&<p>No reviewed customs profile for this destination. The worksheet covers Singapore, Thailand, Indonesia, Vietnam and the Philippines in detail.</p>}</div><div className="extension-panel"><h3>Prepare → review → lodge</h3><p>1. Complete and download this worksheet.</p><p>2. Ask your importer / agent to confirm classification, licences and origin requirements.</p><p>3. Lodge official forms through the authority’s process.</p><p>4. Record externally issued references after acceptance.</p><small>Sources checked {CUSTOMS_REVIEWED}. Requirements depend on the exact goods and may change.</small></div></aside></div>
  </section>
}
