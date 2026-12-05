import { useState } from 'react';
import { ChevronRight, PackageCheck, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useQuery, type Data } from '../api';
import { useWorkspace } from '../context';
import { money, toMinor } from '../../shared/format';
import { AsyncForm, Badge, Button, Confirmation, Empty, ErrorState, Field, IconButton, Loading, Modal, Option, PageHeader, Panel, SearchBox, Table, dateLabel, field, matches } from '../components/ui';

type Order = Data<'purchases:list'>[number];
const purchaseBadge = (status: Order['status']) => <Badge tone={status === 'RECEIVED' ? 'success' : 'warning'}>{status === 'RECEIVED' ? 'Received' : 'Pending'}</Badge>;

function PurchaseForm({ close, done }: { close: () => void; done: () => void }) {
  const { config, notify } = useWorkspace();
  const query = useQuery('catalog:products', {});
  const [product, setProduct] = useState('');
  const [lines, setLines] = useState<{ productId: string; name: string; quantity: string; cost: string }[]>([]);
  const choices = query.data?.filter(p => !p.archivedAt && !lines.some(line => line.productId === p.id)) ?? [];
  return <Modal title="Create purchase order" close={close} wide><AsyncForm close={close} label="Create order" submit={async values => {
    const result = await api('purchases:create', { supplierId: field(values, 'supplier'), lines: lines.map(line => ({ productId: line.productId, quantity: Number(line.quantity), unitCost: toMinor(line.cost) })) });
    notify('Purchase order created · ' + result.number); done();
  }}>
    <Field label="Supplier"><Option name="supplier" defaultValue="" required><option value="" disabled>Choose a supplier</option>{config.suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Option></Field>
    {!config.suppliers.length && <p className="muted">Add an active supplier before creating an order.</p>}
    <div className="purchase-picker"><Option aria-label="Product to add" value={product} onChange={event => setProduct(event.target.value)}><option value="">Choose a product</option>{choices.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</Option>
      <Button disabled={!product} onClick={() => { const p = choices.find(item => item.id === product); if (p) setLines([...lines, { productId: p.id, name: p.name, quantity: '1', cost: ((p.cost ?? 0) / 100).toFixed(2) }]); setProduct(''); }}><Plus size={16} /> Add line</Button>
    </div>
    {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && <Loading />}
    <Table compact headers={['Product', 'Quantity', 'Unit cost (' + config.currency + ')', '']} rows={lines.map(line => ({ key: line.productId, cells: [
      line.name, <input aria-label={'Quantity for ' + line.name} type="number" min="1" max="10000" value={line.quantity} required onChange={event => setLines(current => current.map(item => item === line ? { ...item, quantity: event.target.value } : item))} />,
      <input aria-label={'Unit cost for ' + line.name} type="number" step="0.01" min="0" required value={line.cost} onChange={event => setLines(current => current.map(item => item === line ? { ...item, cost: event.target.value } : item))} />,
      <IconButton label={'Remove ' + line.name} onClick={() => setLines(current => current.filter(item => item !== line))}><Trash2 size={16} /></IconButton>,
    ] }))} empty="No purchase lines added" />
  </AsyncForm></Modal>;
}

export default function Purchases() {
  const query = useQuery('purchases:list', {});
  const { config, notify } = useWorkspace();
  const { id } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(false);
  const [receive, setReceive] = useState<Order>();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const order = query.data?.find(item => item.id === id);
  const cash = (value: number) => money(value, config.currency);
  const list = query.data?.filter(item => (!status || item.status === status) && matches(search, item.number, item.supplier.name)) ?? [];

  return <>
    <PageHeader title="Purchases" description="Create purchase orders and receive supplier deliveries into stock." actions={<Button variant="primary" onClick={() => setForm(true)}><Plus size={17} /> New purchase order</Button>} />
    <Panel><div className="table-toolbar"><SearchBox value={search} onChange={setSearch} label="Search purchases" placeholder="Search order or supplier…" /><Option aria-label="Purchase status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option><option value="PENDING">Pending</option><option value="RECEIVED">Received</option></Option><span className="table-count">{list.length} orders</span></div>
      {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !query.data && <Loading />}
      {query.data && <Table headers={['Order', 'Supplier', 'Created', 'Lines', 'Total', 'Status', '']} rows={list.map(item => ({ key: item.id, cells: [
        <Link className="text-link" to={'/purchases/' + item.id}>{item.number}</Link>, item.supplier.name, dateLabel(item.createdAt), item.items.length, <strong>{cash(item.total)}</strong>, purchaseBadge(item.status),
        <div className="row-actions">{item.status === 'PENDING' && <Button onClick={() => setReceive(item)}><PackageCheck size={16} /> Receive</Button>}<Link className="icon-button" aria-label={'View ' + item.number} to={'/purchases/' + item.id}><ChevronRight size={17} /></Link></div>,
      ] }))} />}
    </Panel>
    {form && <PurchaseForm close={() => setForm(false)} done={query.refresh} />}
    {id && <Modal title={order?.number ?? 'Purchase order'} description={order?.supplier.name} close={() => navigate('/purchases')} wide>
      {query.loading && !order && <Loading />}
      {!query.loading && !order && <Empty title="Purchase order unavailable" />}
      {order && <><div className="modal-body invoice-summary"><div><span>Created</span><strong>{dateLabel(order.createdAt)}</strong></div><div><span>Receipt status</span>{purchaseBadge(order.status)}{order.receivedAt && <small>{dateLabel(order.receivedAt)}</small>}</div></div>
        <Table headers={['Product', 'Quantity', 'Unit cost', 'Line total']} rows={order.items.map(item => ({ key: item.id, cells: [item.name, item.quantity, cash(item.unitCost), cash(item.quantity * item.unitCost)] }))} />
        <div className="modal-footer"><strong>{cash(order.total)}</strong>{order.status === 'PENDING' && <Button variant="primary" onClick={() => setReceive(order)}><PackageCheck size={17} /> Receive stock</Button>}</div></>}
    </Modal>}
    {receive && <Confirmation title={'Receive ' + receive.number + '?'} description="Add the quantities on this order to inventory and record the receipt." close={() => setReceive(undefined)} action={async () => {
      await api('purchases:receive', { id: receive.id }); query.refresh(); notify('Purchase received and stock updated.');
    }} />}
  </>;
}
