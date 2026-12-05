import { useState } from 'react';
import { Download, ExternalLink, Printer, ReceiptText, Undo2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, message, useQuery, type Data } from '../api';
import { useWorkspace } from '../context';
import { money, paymentName } from '../../shared/format';
import { AsyncForm, Badge, Button, DateFilter, ErrorState, Field, Loading, Modal, PageHeader, Panel, SearchBox, Table, field, periodRange, timeLabel } from '../components/ui';

type Receipt = Data<'sales:detail'>;
export function SalesReceipt({ sale, close, refresh }: { sale: Receipt; close: () => void; refresh?: () => void }) {
  const { user, notify } = useWorkspace();
  const [cancel, setCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const cash = (value: number) => money(value, sale.currency);
  const snap = JSON.parse(sale.customerSnapshot) as { name: string; phone?: string; address?: string };
  async function exportInvoice(print: boolean) {
    setBusy(true);
    try { if (await api('sales:invoice', { id: sale.id, print })) notify(print ? 'Receipt sent to printer.' : 'PDF invoice saved.'); }
    catch (error) { notify(message(error), true); }
    finally { setBusy(false); }
  }
  return <Modal title={sale.invoice} description={'Invoice · ' + timeLabel(sale.createdAt)} close={close} wide>
    <div className="modal-body invoice-summary"><div><span className="muted">Customer</span><strong>{snap.name}</strong>{snap.phone && <small>{snap.phone}</small>}{snap.address && <small>{snap.address}</small>}</div><div><span className="muted">Cashier</span><strong>{sale.cashier.name}</strong><Badge tone={sale.status === 'COMPLETED' ? 'success' : 'danger'}>{sale.status === 'COMPLETED' ? 'Paid' : 'Cancelled'}</Badge></div></div>
    <Table headers={['Product', 'SKU', 'Quantity', 'Unit price', 'Net total']} rows={sale.items.map(item => ({ key: item.id, cells: [item.name, item.sku, item.quantity, cash(item.unitPrice), cash(item.net)] }))} />
    <dl className="invoice-totals"><div><dt>Subtotal</dt><dd>{cash(sale.subtotal)}</dd></div><div><dt>Discount</dt><dd>{cash(sale.discount)}</dd></div><div><dt>Tax ({sale.taxBps / 100}%)</dt><dd>{cash(sale.tax)}</dd></div><div className="invoice-grand"><dt>Total · {paymentName(sale.payment?.method ?? 'Unknown')}</dt><dd>{cash(sale.total)}</dd></div></dl>
    <div className="modal-footer">{user.roleCode === 'ADMIN' && sale.status === 'COMPLETED' && refresh && <Button variant="ghost" onClick={() => setCancel(true)}><Undo2 size={16} /> Cancel sale</Button>}<Button onClick={() => void exportInvoice(true)} disabled={busy}><Printer size={16} /> Print</Button><Button variant="primary" onClick={() => void exportInvoice(false)} disabled={busy}><Download size={16} /> Download PDF</Button></div>
    {cancel && <Modal title="Cancel this sale?" description="The recorded payment will be marked reversed and all items will be returned to stock. Complete any actual refund separately." close={() => setCancel(false)}>
      <AsyncForm danger label="Cancel sale" close={() => setCancel(false)} submit={async values => { await api('sales:cancel', { id: sale.id, reason: field(values, 'reason') }); refresh?.(); notify('Sale cancelled and stock returned.'); }}>
        <Field label="Reason for cancellation"><input autoFocus name="reason" maxLength={120} required /></Field>
      </AsyncForm>
    </Modal>}
  </Modal>;
}

function SaleDetail({ id, close, onChange }: { id: string; close: () => void; onChange: () => void }) {
  const detail = useQuery('sales:detail', { id });
  if (!detail.data) return <Modal title="Invoice details" close={close}>{detail.error ? <ErrorState error={detail.error} retry={detail.refresh} /> : <Loading />}</Modal>;
  return <SalesReceipt sale={detail.data} close={close} refresh={() => { detail.refresh(); onChange(); }} />;
}

export default function Sales() {
  const navigate = useNavigate();
  const { id } = useParams();
  const { notify } = useWorkspace();
  const [range, setRange] = useState(periodRange('Last 30 days'));
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const filters = { ...range, search };
  const query = useQuery('sales:list', filters);
  async function exportCsv() {
    setBusy(true);
    try { if (await api('sales:export', filters)) notify('Sales CSV saved.'); }
    catch (error) { notify(message(error), true); }
    finally { setBusy(false); }
  }
  return <>
    <PageHeader title="Sales" description="Review completed and cancelled transactions and access invoices." actions={<><DateFilter initial="Last 30 days" range={range} setRange={setRange} /><Button onClick={() => void exportCsv()} disabled={busy}><Download size={16} /> Export CSV</Button></>} />
    <Panel><div className="table-toolbar"><SearchBox value={search} onChange={setSearch} label="Search transactions" placeholder="Search invoice, customer, or cashier…" /><span className="table-count">{query.data?.length ?? 0} transactions</span></div>
      {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !query.data && <Loading />}
      {query.data && <Table headers={['Invoice', 'Date', 'Customer', 'Cashier', 'Items', 'Tax', 'Discount', 'Total', 'Payment', 'Status', '']} rows={query.data.map(sale => ({ key: sale.id, cells: [
        <Link className="text-link" to={'/sales/' + sale.id}><ReceiptText size={15} />{sale.invoice}</Link>, timeLabel(sale.createdAt), (JSON.parse(sale.customerSnapshot) as { name: string }).name,
        sale.cashier.name, sale._count.items, money(sale.tax, sale.currency), money(sale.discount, sale.currency), <strong>{money(sale.total, sale.currency)}</strong>, paymentName(sale.payment?.method ?? 'Unknown'),
        <Badge tone={sale.status === 'COMPLETED' ? 'success' : 'danger'}>{sale.status === 'COMPLETED' ? 'Paid' : 'Cancelled'}</Badge>, <Link className="icon-button" aria-label={'View ' + sale.invoice} to={'/sales/' + sale.id}><ExternalLink size={16} /></Link>,
      ] }))} />}
    </Panel>
    {id && <SaleDetail key={id} id={id} close={() => navigate('/sales')} onChange={query.refresh} />}
  </>;
}
