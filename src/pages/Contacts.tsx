import { useState } from 'react';
import { Archive, ExternalLink, Pencil, Plus, RotateCcw } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useQuery } from '../api';
import { useWorkspace } from '../context';
import { money } from '../../shared/format';
import { ContactFields, contactValues, type Contact } from '../components/ContactFields';
import { initials } from '../components/Shell';
import { AsyncForm, Badge, Button, Confirmation, ErrorState, IconButton, Loading, Modal, Option, PageHeader, Panel, SearchBox, Table, dateLabel, field, matches } from '../components/ui';

type Entry = Contact & { id: string; archivedAt: Date | null; createdAt: Date };

function CustomerDetail({ id }: { id: string }) {
  const query = useQuery('customers:detail', { id });
  const { config } = useWorkspace();
  const customer = query.data;
  if (query.error) return <ErrorState error={query.error} retry={query.refresh} />;
  if (!customer) return <Loading />;
  return <>
    <PageHeader title={customer.name} description={'Customer since ' + dateLabel(customer.createdAt)} actions={<Link className="button button-secondary" to="/customers">All customers</Link>} />
    <div className="summary-strip inventory-summary"><div><span>Completed sales</span><strong>{customer.orders}</strong></div><div><span>Total payments</span><strong>{money(customer.totalSpent, config.currency)}</strong></div><div><span>Average payment</span><strong>{money(customer.average, config.currency)}</strong></div></div>
    <Panel title="Contact details"><div className="details-grid"><div><span>Phone</span><strong>{customer.phone || '—'}</strong></div><div><span>Email</span><strong>{customer.email || '—'}</strong></div><div><span>Address</span><strong>{customer.address || '—'}</strong></div></div></Panel>
    <Panel title="Purchase history"><Table headers={['Invoice', 'Date', 'Items', 'Total', 'Status']} rows={customer.sales.map(sale => ({ key: sale.id, cells: [<Link className="text-link" to={'/sales/' + sale.id}>{sale.invoice}</Link>, dateLabel(sale.createdAt), sale._count.items, money(sale.total, sale.currency), <Badge tone={sale.status === 'COMPLETED' ? 'success' : 'danger'}>{sale.status === 'COMPLETED' ? 'Paid' : 'Cancelled'}</Badge>] }))} /></Panel>
  </>;
}

function SupplierDetail({ id }: { id: string }) {
  const query = useQuery('suppliers:detail', { id });
  const { config } = useWorkspace();
  const supplier = query.data;
  if (query.error) return <ErrorState error={query.error} retry={query.refresh} />;
  if (!supplier) return <Loading />;
  return <>
    <PageHeader title={supplier.name} description="Supplier profile and purchase history" actions={<Link className="button button-secondary" to="/suppliers">All suppliers</Link>} />
    <Panel title="Contact details"><div className="details-grid"><div><span>Contact person</span><strong>{supplier.contact || '—'}</strong></div><div><span>Phone</span><strong>{supplier.phone || '—'}</strong></div><div><span>Email</span><strong>{supplier.email || '—'}</strong></div><div><span>Address</span><strong>{supplier.address || '—'}</strong></div></div></Panel>
    <Panel title="Supplied products"><Table headers={['Product', 'SKU', 'Current stock']} rows={supplier.products.map(product => ({ key: product.id, cells: [<Link className="text-link" to={'/inventory?search=' + encodeURIComponent(product.sku)}>{product.name}</Link>, product.sku, product.stock] }))} /></Panel>
    <Panel title="Purchase history"><Table headers={['Order', 'Date', 'Products', 'Total', 'Status']} rows={supplier.purchases.map(order => ({ key: order.id, cells: [<Link className="text-link" to={'/purchases/' + order.id}>{order.number}</Link>, dateLabel(order.createdAt), order.items.map(item => item.name).join(', '), money(order.total, config.currency), <Badge tone={order.status === 'RECEIVED' ? 'success' : 'warning'}>{order.status === 'RECEIVED' ? 'Received' : 'Pending'}</Badge>] }))} /></Panel>
  </>;
}

function ContactList({ supplier }: { supplier: boolean }) {
  const kind = supplier ? 'supplier' : 'customer';
  const prefix = supplier ? '/suppliers' : '/customers';
  const { config, refresh, notify } = useWorkspace();
  const navigate = useNavigate();
  const query = useQuery(supplier ? 'suppliers:list' : 'customers:list', {});
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [form, setForm] = useState<{ item?: Entry }>();
  const [archive, setArchive] = useState<Entry>();
  const values = query.data?.filter(person => (status === 'all' || (status === 'archived') === Boolean(person.archivedAt)) && matches(search, person.name, person.phone, person.email, 'contact' in person ? person.contact : undefined)) ?? [];
  async function done(text: string) { query.refresh(); await refresh(); notify(text); }

  return <>
    <PageHeader title={supplier ? 'Suppliers' : 'Customers'} description={supplier ? 'Manage supplier contacts, supplied products, and purchase history.' : 'Manage your customer directory and review purchase history.'} actions={<Button variant="primary" onClick={() => setForm({})}><Plus size={17} /> Add {kind}</Button>} />
    <Panel><div className="table-toolbar"><SearchBox value={search} onChange={setSearch} placeholder={'Search ' + kind + 's…'} label={'Search ' + kind + 's'} /><Option aria-label="Record status" value={status} onChange={event => setStatus(event.target.value)}><option value="active">Active</option><option value="archived">Archived</option><option value="all">All records</option></Option><span className="table-count">{values.length} {kind}s</span></div>
      {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !query.data && <Loading />}
      {query.data && <Table headers={[supplier ? 'Company' : 'Name', 'Phone', 'Email', supplier ? 'Purchase orders' : 'Total payments', 'Status', '']} rows={values.map(person => ({
        key: person.id, cells: [<Link className="person-cell" to={prefix + '/' + person.id}><span className="avatar">{initials(person.name)}</span><div className="stack"><strong>{person.name}</strong><small>{'contact' in person ? person.contact : 'Since ' + dateLabel(person.createdAt)}</small></div></Link>, person.phone || '—', person.email || '—',
          '_count' in person ? person._count.purchases : money(person.totalSpent, config.currency), person.archivedAt ? <Badge>Archived</Badge> : <Badge tone="success">Active</Badge>,
          <div className="row-actions"><IconButton label={'View ' + person.name} onClick={() => navigate(prefix + '/' + person.id)}><ExternalLink size={16} /></IconButton><IconButton label={'Edit ' + person.name} onClick={() => setForm({ item: person })}><Pencil size={16} /></IconButton><IconButton label={(person.archivedAt ? 'Restore ' : 'Archive ') + person.name} onClick={() => setArchive(person)}>{person.archivedAt ? <RotateCcw size={16} /> : <Archive size={16} />}</IconButton></div>],
      }))} />}
    </Panel>
    {form && <Modal title={(form.item ? 'Edit ' : 'Add ') + kind} close={() => setForm(undefined)}><AsyncForm close={() => setForm(undefined)} label={form.item ? 'Save changes' : 'Create ' + kind} submit={async data => {
      const input = { ...contactValues(data), id: form.item?.id };
      if (supplier) await api('suppliers:save', { ...input, contact: field(data, 'contact') });
      else await api('customers:save', input);
      await done(form.item ? 'Contact updated.' : 'Contact added.');
    }}><ContactFields item={form.item} supplier={supplier} /></AsyncForm></Modal>}
    {archive && <Confirmation title={(archive.archivedAt ? 'Restore ' : 'Archive ') + archive.name + '?'} description={archive.archivedAt ? 'Make this contact available for new transactions.' : 'Hide this contact from new transactions and preserve its history.'} close={() => setArchive(undefined)} danger={!archive.archivedAt} action={async () => {
      const input = { id: archive.id, archived: !archive.archivedAt };
      await api(supplier ? 'suppliers:archive' : 'customers:archive', input); await done(archive.archivedAt ? 'Contact restored.' : 'Contact archived.');
    }} />}
  </>;
}

export default function Contacts({ supplier = false }: { supplier?: boolean }) {
  const { id } = useParams();
  if (id) return supplier ? <SupplierDetail id={id} /> : <CustomerDetail id={id} />;
  return <ContactList key={String(supplier)} supplier={supplier} />;
}
