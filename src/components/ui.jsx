import { useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, Check, CircleHelp, Info, Loader2, X, Inbox } from 'lucide-react'

export function PageHead({ eyebrow, title, description, actions, children }) {
  return <div className="page-head"><div className="page-head-copy">{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{description && <p>{description}</p>}{children}</div>{actions && <div className="page-head-actions">{actions}</div>}</div>
}

export function Panel({ title, subtitle, actions, children, className = '', tone }) {
  return <section className={`panel ${tone ? `panel-${tone}` : ''} ${className}`}>{(title || actions) && <header className="panel-head"><div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>{actions && <div className="panel-actions">{actions}</div>}</header>}{children}</section>
}

export function Button({ variant = 'default', size, icon: Icon, children, loading, type = 'button', className = '', ...props }) {
  return <button type={type} className={`btn ${variant} ${size || ''} ${className}`} disabled={props.disabled || loading} {...props}>{loading ? <Loader2 size={16} className="spin" aria-hidden="true"/> : Icon && <Icon size={16} aria-hidden="true"/>}{children}</button>
}

const STATUS_TONES = {
  draft: ['neutral', '○'], ready_for_review: ['info', '◐'], changes_requested: ['warning', '!'], approved: ['success', '✓'], archived: ['neutral', '—'],
  not_assessed: ['neutral', '○'], information_missing: ['warning', '?'], action_required: ['warning', '!'], evidence_uploaded: ['info', '↑'], pending_review: ['info', '◐'], verified: ['success', '✓'], rejected: ['danger', '✕'], not_applicable: ['neutral', '—'],
  applies: ['info', '●'], unknown: ['warning', '?'],
  final: ['success', '✓'], superseded: ['warning', '!'],
  reviewed: ['success', '✓'], handoff: ['info', '◐'], unsupported: ['danger', '!'],
  critical: ['danger', '!'], high: ['warning', '!'], medium: ['info', '●'], info: ['neutral', '○'],
  admin: ['info', '●'], operations: ['neutral', '●'], reviewer: ['success', '●'], readonly: ['neutral', '○']
}
export function Badge({ status, label, tone, children }) {
  const [resolvedTone, symbol] = STATUS_TONES[status] || [tone || 'neutral', '●']
  return <span className={`badge ${tone || resolvedTone}`}><span aria-hidden="true" className="badge-symbol">{symbol}</span>{label || children || String(status || '').replace(/_/g, ' ')}</span>
}

export function Field({ label, help, error, required, children, wide, inline, id: givenId }) {
  const auto = useId(); const id = givenId || auto
  return <div className={`field ${wide ? 'wide' : ''} ${inline ? 'inline' : ''} ${error ? 'has-error' : ''}`}>
    <label htmlFor={id}>{label}{required && <span className="required" aria-hidden="true"> *</span>}</label>
    {typeof children === 'function' ? children({ id, 'aria-invalid': Boolean(error) || undefined, 'aria-describedby': [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined }) : children}
    {help && <small id={`${id}-help`} className="field-help">{help}</small>}
    {error && <small id={`${id}-error`} className="field-error" role="alert"><AlertTriangle size={13} aria-hidden="true"/>{error}</small>}
  </div>
}

export function HelpTip({ text }) {
  const [open, setOpen] = useState(false)
  return <span className="help-tip"><button type="button" className="help-tip-button" aria-label="Field help" aria-expanded={open} onClick={() => setOpen(o => !o)}><CircleHelp size={14}/></button>{open && <span role="tooltip" className="help-tip-bubble">{text}</span>}</span>
}

export function Notice({ tone = 'info', title, children, onClose, actions }) {
  const Icon = tone === 'danger' || tone === 'warning' ? AlertTriangle : tone === 'success' ? Check : Info
  return <div className={`notice ${tone}`} role={tone === 'danger' ? 'alert' : 'status'}><Icon size={18} aria-hidden="true"/><div className="notice-body">{title && <b>{title}</b>}{children && <div>{children}</div>}{actions && <div className="notice-actions">{actions}</div>}</div>{onClose && <button type="button" className="icon-btn" aria-label="Dismiss" onClick={onClose}><X size={15}/></button>}</div>
}

export function LoadingState({ label = 'Loading…' }) { return <div className="state loading" role="status" aria-live="polite"><Loader2 size={22} className="spin" aria-hidden="true"/><span>{label}</span></div> }
export function EmptyState({ title, children, action, icon: Icon = Inbox }) { return <div className="state empty"><Icon size={30} aria-hidden="true"/><h3>{title}</h3>{children && <p>{children}</p>}{action}</div> }
export function ErrorState({ error, retry }) { return <div className="state error" role="alert"><AlertTriangle size={26} aria-hidden="true"/><h3>Something went wrong</h3><p>{error?.message || String(error)}</p>{retry && <Button variant="ghost" onClick={retry}>Try again</Button>}</div> }

export function ConfirmDialog({ open, title, children, confirmLabel = 'Confirm', tone = 'primary', onConfirm, onCancel, busy }) {
  const ref = useRef(null)
  useEffect(() => { if (open) ref.current?.querySelector('button')?.focus() }, [open])
  useEffect(() => { if (!open) return; const onKey = event => { if (event.key === 'Escape') onCancel() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [open, onCancel])
  if (!open) return null
  return <div className="dialog-backdrop" onClick={onCancel}><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" ref={ref} onClick={event => event.stopPropagation()}><h2 id="dialog-title">{title}</h2><div className="dialog-body">{children}</div><div className="dialog-actions"><Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button><Button variant={tone} onClick={onConfirm} loading={busy}>{confirmLabel}</Button></div></div></div>
}

export function Tabs({ tabs, current, onChange }) {
  return <div className="tabs" role="tablist">{tabs.map(tab => <button key={tab.id} role="tab" type="button" aria-selected={current === tab.id} className={current === tab.id ? 'active' : ''} onClick={() => onChange(tab.id)}>{tab.icon && <tab.icon size={15} aria-hidden="true"/>}<span>{tab.label}</span>{tab.count !== undefined && <em>{tab.count}</em>}</button>)}</div>
}

export function Pagination({ page, pageSize, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages <= 1) return <div className="pagination"><span>{total} record{total === 1 ? '' : 's'}</span></div>
  return <nav className="pagination" aria-label="Pagination"><span>{total} records · page {page} of {pages}</span><div><Button variant="ghost" size="small" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button><Button variant="ghost" size="small" disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</Button></div></nav>
}

export const fmtDate = value => (value ? new Intl.DateTimeFormat('en-MY', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value)) : '—')
export const fmtDateTime = value => (value ? new Intl.DateTimeFormat('en-MY', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : '—')
export const fmtMoney = (value, currency = 'USD') => (Number.isFinite(Number(value)) ? `${currency} ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—')
export const fmtNumber = value => (Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-US', { maximumFractionDigits: 3 }) : '—')
export const fmtBytes = value => (value > 999999 ? `${(value / 1000000).toFixed(1)} MB` : `${Math.max(1, Math.round(value / 1000))} KB`)
