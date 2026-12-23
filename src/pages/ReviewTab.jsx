import { useEffect, useState } from 'react'
import { Send, Undo2, Check, X } from 'lucide-react'
import { api, newIdempotencyKey } from '../api.js'
import { useAuth } from '../App.jsx'
import { Panel, Button, Badge, Notice, Field, LoadingState, fmtDateTime } from '../components/ui.jsx'
import { describe } from './DashboardPage.jsx'

export default function ReviewTab({ shipment, reload, act, busy }) {
  const { can } = useAuth()
  const [comment, setComment] = useState('')
  const [activity, setActivity] = useState(null)
  useEffect(() => { api.get(`/api/shipments/${shipment.id}/activity`).then(a => setActivity(a.items)).catch(() => setActivity([])) }, [shipment.id, shipment.revision, shipment.updatedAt])
  const r = shipment.readiness
  return <div className="review-layout">
    <div>
      <Panel title="Internal review" subtitle="Submission and approval are internal decisions recorded against a ruleset version and material revision. They never mean customs clearance.">
        <dl className="facts compact">
          <div><dt>Status</dt><dd><Badge status={shipment.status} label={shipment.statusLabel}/></dd></div>
          <div><dt>Information</dt><dd>{r.information.complete ? 'Complete' : `${r.information.missing} required field(s) missing`}</dd></div>
          <div><dt>Internal documents</dt><dd>{r.internalDocuments.complete ? 'Invoice and packing list finalised at the current revision' : 'Not finalised at the current revision'}</dd></div>
          <div><dt>Requirements</dt><dd>{r.requirements.applicable} applicable · {Object.entries(r.requirements.byStatus).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(', ') || 'none'}{r.requirements.unresolvedUnknown ? ` · ${r.requirements.unresolvedUnknown} unresolved unknown` : ''}</dd></div>
          <div><dt>Evaluation</dt><dd>{shipment.evaluation ? `${shipment.evaluation.rulesetVersion} · material revision ${shipment.evaluation.materialRevision} · ${shipment.evaluation.current ? 'current' : 'out of date'}` : 'none'}</dd></div>
        </dl>
        {shipment.status === 'ready_for_review' && r.blockingForApproval.length > 0 && <Notice tone="warning" title="Approval is blocked until these are verified or marked not applicable"><ul className="plain-list">{r.blockingForApproval.map(b => <li key={b.ruleId}>{b.title} — {b.status.replace(/_/g, ' ')}</li>)}</ul></Notice>}
        {['draft', 'changes_requested'].includes(shipment.status) && r.blockingForSubmission.length > 0 && <Notice tone="info" title="Before submission"><ul className="plain-list">{!r.information.complete && <li>Complete the missing required fields.</li>}{!r.internalDocuments.complete && <li>Finalise the commercial invoice and packing list.</li>}{r.blockingForSubmission.map(b => <li key={b.ruleId}>{b.title} — {b.status.replace(/_/g, ' ')}</li>)}</ul></Notice>}
        <Field label="Comment" help="Required when requesting changes. Stored with the decision.">{props => <textarea {...props} rows={3} value={comment} onChange={e => setComment(e.target.value)} maxLength={2000}/>}</Field>
        <div className="form-row">
          {can('shipments.submit') && ['draft', 'changes_requested'].includes(shipment.status) && <Button variant="primary" icon={Send} disabled={!r.canSubmit} loading={busy === 'submit'} onClick={() => act('submit', () => api.post(`/api/shipments/${shipment.id}/submit`, { comment }, { idempotencyKey: newIdempotencyKey() }), 'Submitted for internal review.')}>Submit for internal review</Button>}
          {can('shipments.submit') && shipment.status === 'ready_for_review' && <Button variant="ghost" icon={Undo2} loading={busy === 'withdraw'} onClick={() => act('withdraw', () => api.post(`/api/shipments/${shipment.id}/withdraw`), 'Withdrawn from review.')}>Withdraw</Button>}
          {can('review.decide') && shipment.status === 'ready_for_review' && <>
            <Button variant="primary" icon={Check} disabled={!r.canApprove} loading={busy === 'approve'} title={r.canApprove ? '' : 'Blocked: see the list above'} onClick={() => act('approve', () => api.post(`/api/shipments/${shipment.id}/decision`, { decision: 'approved', comment }, { idempotencyKey: newIdempotencyKey() }), 'Document package approved (internal).')}>Approve document package</Button>
            <Button variant="danger" icon={X} disabled={!comment.trim()} loading={busy === 'changes'} onClick={() => act('changes', () => api.post(`/api/shipments/${shipment.id}/decision`, { decision: 'changes_requested', comment }, { idempotencyKey: newIdempotencyKey() }), 'Changes requested.')}>Request changes</Button>
          </>}
          {!can('shipments.submit') && !can('review.decide') && <span className="muted">Your role can view the review state but not change it.</span>}
        </div>
      </Panel>
      <Panel title="Decisions">
        {shipment.decisions.length ? <ul className="decision-list">{shipment.decisions.map(d => <li key={d.id} className={d.supersededAt ? 'superseded' : ''}><Badge status={d.decision === 'approved' ? 'approved' : d.decision === 'changes_requested' ? 'changes_requested' : d.decision === 'submitted' ? 'ready_for_review' : 'draft'} label={d.decision.replace('_', ' ')}/><div><b>{d.decidedBy?.name}</b> · {fmtDateTime(d.decidedAt)} · material revision {d.materialRevision}{d.rulesetVersion ? ` · ${d.rulesetVersion}` : ''}{d.comment && <p>{d.comment}</p>}{d.supersededAt && <small>Superseded {fmtDateTime(d.supersededAt)}: {d.supersededReason}</small>}</div></li>)}</ul> : <p className="muted">No review decisions yet.</p>}
      </Panel>
    </div>
    <Panel title="Activity history" subtitle="Append-only audit events for this shipment, its evidence and its documents">
      {!activity ? <LoadingState/> : activity.length ? <ul className="activity-list">{activity.map(event => <li key={event.id}><span className="activity-time">{fmtDateTime(event.createdAt)}</span><span className="activity-actor">{event.actor?.name || 'System'}</span><span className="activity-action">{describe(event)}</span></li>)}</ul> : <p className="muted">No activity yet.</p>}
    </Panel>
  </div>
}
