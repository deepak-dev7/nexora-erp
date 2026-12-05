import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CalendarDays, ChevronDown, CircleCheck, Database, LoaderCircle, Search, X } from 'lucide-react';
import { format, parseISO, startOfMonth, subDays } from 'date-fns';
import { message } from '../api';

export function Button({ variant = 'secondary', className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) {
  return <button type="button" className={'button button-' + variant + ' ' + className} {...props}>{children}</button>;
}

export function IconButton({ label, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className="icon-button" title={label} aria-label={label} {...props}>{children}</button>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="page-actions">{actions}</div>}</div>;
}

export function Panel({ title, subtitle, actions, children, className = '' }: { title?: string; subtitle?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={'panel ' + className}>{(title || actions) && <div className="panel-heading"><div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>{actions}</div>}{children}</section>;
}

export function Empty({ title = 'No records found', description }: { title?: string; description?: string }) {
  return <div className="empty-state"><span><Database size={19} /></span><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}

export function ErrorState({ error, retry }: { error: string; retry?: () => void }) {
  return <div role="alert" className="error-state"><AlertCircle size={17} /><span>{error}</span>{retry && <Button onClick={retry}>Retry</Button>}</div>;
}

export function Loading() {
  return <div className="skeleton-list" aria-label="Loading" role="status"><div /><div /><div /><div /></div>;
}

export function SearchBox({ value, onChange, label = 'Search records', placeholder = 'Search…' }: { value: string; onChange: (value: string) => void; label?: string; placeholder?: string }) {
  return <label className="search-box"><Search size={17} /><input aria-label={label} value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} />{value && <IconButton label="Clear search" onClick={() => onChange('')}><X size={14} /></IconButton>}</label>;
}

export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  const labelId = useId();
  const control = isValidElement<{ 'aria-labelledby'?: string }>(children)
    && (children.type === Option || children.type === 'input' || children.type === 'textarea' || children.type === 'select')
    ? cloneElement(children, { 'aria-labelledby': labelId }) : children;
  return <label className={'field' + (wide ? ' field-wide' : '')}><span id={labelId}>{label}</span>{control}</label>;
}

export function Option({ children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <div className="select-wrap"><select {...props}>{children}</select><ChevronDown size={15} aria-hidden="true" /></div>;
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'indigo'; children: ReactNode }) {
  return <span className={'badge badge-' + tone}>{children}</span>;
}

export function StockBadge({ stock, reorderLevel, archivedAt }: { stock: number; reorderLevel: number; archivedAt?: Date | null }) {
  if (archivedAt) return <Badge>Archived</Badge>;
  if (stock === 0) return <Badge tone="danger">Out of stock</Badge>;
  return stock <= reorderLevel ? <Badge tone="warning">Low stock</Badge> : <Badge tone="success">In stock</Badge>;
}

export function Table({ headers, rows, empty, compact = false }: { headers: string[]; rows: { key: string; cells: ReactNode[] }[]; empty?: string; compact?: boolean }) {
  if (rows.length === 0) return <Empty title={empty} />;
  return <div className="table-wrap"><table className={compact ? 'table-compact' : ''}><thead><tr>{headers.map((header, index) => <th key={index} scope="col">{header || <span className="sr-only">Actions</span>}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.key}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table></div>;
}

export function Modal({ title, description, close, children, wide = false }: { title: string; description?: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return createPortal(<dialog ref={dialog} aria-label={title} className={wide ? 'modal modal-wide' : 'modal'} onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="modal-shell"><div className="modal-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div><IconButton label="Close dialog" onClick={close}><X size={20} /></IconButton></div>{children}</div>
  </dialog>, document.body);
}

export function AsyncForm({ submit, close, label = 'Save changes', children, danger = false }: { submit: (form: FormData) => Promise<void>; close: () => void; label?: string; children?: ReactNode; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try { await submit(values); close(); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={handle}><div className="modal-body">{children}{error && <ErrorState error={error} />}</div><div className="modal-footer"><Button onClick={close} disabled={busy}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} type="submit" disabled={busy}>{busy && <LoaderCircle size={16} className="spin" />}{label}</Button></div></form>;
}

export function Confirmation({ title, description, action, close, danger }: { title: string; description: string; action: () => Promise<unknown>; close: () => void; danger?: boolean }) {
  return <Modal title={title} close={close}><AsyncForm close={close} label="Confirm" danger={danger} submit={async () => { await action(); }}><p className="muted">{description}</p></AsyncForm></Modal>;
}

export function Toast({ value, dismiss }: { value: { message: string; error?: boolean }; dismiss: () => void }) {
  return <div className={'toast' + (value.error ? ' toast-error' : '')} role={value.error ? 'alert' : 'status'}>{value.error ? <AlertCircle size={19} /> : <CircleCheck size={19} />}<span>{value.message}</span><IconButton label="Dismiss notification" onClick={dismiss}><X size={16} /></IconButton></div>;
}

export type Range = { from: string; to: string };
export type Period = 'Today' | 'Last 7 days' | 'This month' | 'Last 30 days' | 'Custom range';
export const dateValue = (value = new Date()) => format(value, 'yyyy-MM-dd');
export const dateLabel = (value: Date | string) => format(typeof value === 'string' ? parseISO(value) : value, 'dd MMM yyyy');
export const timeLabel = (value: Date) => format(value, 'dd MMM, HH:mm');
export const field = (values: FormData, key: string) => String(values.get(key) ?? '');
export const matches = (query: string, ...fields: (string | null | undefined)[]) => fields.some(value => value?.toLowerCase().includes(query.trim().toLowerCase()));

export function periodRange(period: Exclude<Period, 'Custom range'>): Range {
  const now = new Date();
  const from = { Today: now, 'Last 7 days': subDays(now, 6), 'This month': startOfMonth(now), 'Last 30 days': subDays(now, 29) }[period];
  return { from: dateValue(from), to: dateValue(now) };
}

export function DateFilter({ range, setRange, initial = 'Last 7 days' }: { range: Range; setRange: (value: Range) => void; initial?: Period }) {
  const [period, setPeriod] = useState(initial);
  const [custom, setCustom] = useState(false);
  return <><div className="period-control"><CalendarDays size={16} /><Option aria-label="Date range" value={period} onChange={event => {
    const value = event.target.value as Period;
    if (value === 'Custom range') setCustom(true);
    else { setPeriod(value); setRange(periodRange(value)); }
  }}>{(['Today', 'Last 7 days', 'This month', 'Last 30 days', 'Custom range'] satisfies Period[]).map(value => <option key={value}>{value}</option>)}</Option>{period === 'Custom range' && <Button variant="ghost" onClick={() => setCustom(true)}>Edit</Button>}</div>
  {custom && <Modal title="Custom date range" close={() => setCustom(false)}><AsyncForm label="Apply dates" close={() => setCustom(false)} submit={async values => {
    const from = field(values, 'from'); const to = field(values, 'to');
    if (from > to) throw new Error('The end date must follow the start date.');
    setRange({ from, to }); setPeriod('Custom range');
  }}><div className="form-grid"><Field label="From"><input name="from" type="date" defaultValue={range.from} required /></Field><Field label="To"><input name="to" type="date" defaultValue={range.to} required /></Field></div></AsyncForm></Modal>}</>;
}
