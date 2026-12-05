import { useEffect, useState } from 'react';
import { Archive, ArrowDownUp, History, Package, Pencil, Plus, RotateCcw, Tags } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { api, useQuery, type Data } from '../api';
import { useWorkspace } from '../context';
import { money, toMinor } from '../../shared/format';
import { AsyncForm, Badge, Button, Confirmation, ErrorState, Field, IconButton, Loading, Modal, Option, PageHeader, Panel, SearchBox, StockBadge, Table, dateLabel, field, matches, timeLabel } from '../components/ui';

type Product = Data<'catalog:products'>[number];

function MovementHistory({ product, close }: { product: Product; close: () => void }) {
  const query = useQuery('catalog:movements', { id: product.id });
  return <Modal title="Stock movement history" description={product.name + ' · ' + product.sku} close={close} wide>
    {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && <Loading />}
    {query.data && <Table headers={['Date', 'Type', 'Change', 'Balance', 'Reference', 'User']} rows={query.data.map(entry => ({ key: entry.id, cells: [timeLabel(entry.createdAt), <Badge>{entry.kind.toLowerCase()}</Badge>, (entry.delta > 0 ? '+' : '') + entry.delta, entry.balance, entry.note, entry.user.name] }))} />}
    <div className="modal-footer"><Button onClick={close}>Done</Button></div>
  </Modal>;
}

export default function Inventory({ productsPage = false }: { productsPage?: boolean }) {
  const query = useQuery('catalog:products', {});
  const { config, refresh, notify } = useWorkspace();
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('search') ?? '');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState(params.get('status') ?? 'active');
  const [modal, setModal] = useState<{ kind: 'product' | 'category' | 'stock' | 'history' | 'archive'; item?: Product }>();
  useEffect(() => {
    setSearch(params.get('search') ?? '');
    setStatus(params.get('status') ?? 'active');
    if (params.get('add') === 'product') setModal({ kind: 'product' });
  }, [params]);
  const close = () => setModal(undefined);
  const p = modal?.item;
  const results = (query.data ?? []).filter(item => {
    const stock = status === 'all' || (status === 'archived' ? Boolean(item.archivedAt) : !item.archivedAt && (status !== 'low' || item.stock <= item.reorderLevel) && (status !== 'empty' || item.stock === 0));
    return stock && (!category || item.categoryId === category) && matches(search, item.name, item.sku, item.barcode, item.category.name);
  });
  const active = (query.data ?? []).filter(item => !item.archivedAt);
  async function update(text: string) { query.refresh(); await refresh(); notify(text); }
  return <>
    <PageHeader title={productsPage ? 'Products' : 'Inventory'} description={productsPage ? 'Manage your product catalog, prices, and categories.' : 'Monitor stock levels and trace every inventory change.'}
      actions={<><Button onClick={() => setModal({ kind: 'category' })}><Tags size={16} /> Categories</Button><Button variant="primary" onClick={() => setModal({ kind: 'product' })}><Plus size={17} /> Add product</Button></>} />
    {!productsPage && <div className="summary-strip inventory-summary"><div><Package size={17}/><span>Active products</span><strong>{active.length}</strong></div><div><ArrowDownUp size={17}/><span>Units in stock</span><strong>{active.reduce((sum, item) => sum + item.stock, 0)}</strong></div><div><History size={17}/><span>Stock value at current cost</span><strong>{money(active.reduce((sum, item) => sum + item.stock * (item.cost ?? 0), 0), config.currency)}</strong></div></div>}
    <Panel><div className="table-toolbar"><SearchBox value={search} onChange={setSearch} label="Search products" placeholder="Search name, SKU or barcode…" />
      <Option aria-label="Filter by category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{config.categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</Option>
      <Option aria-label="Filter stock status" value={status} onChange={event => setStatus(event.target.value)}><option value="active">Active products</option><option value="low">Low stock</option><option value="empty">Out of stock</option><option value="archived">Archived</option><option value="all">All products</option></Option>
      <span className="table-count">{results.length} products</span></div>
      {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !query.data && <Loading />}
      {query.data && <Table headers={['Product', 'SKU', 'Category', 'Cost price', 'Selling price', 'Stock', 'Status', '']} rows={results.map(item => ({
        key: item.id, cells: [<div className="product-cell"><span><Package size={16} /></span><div className="stack"><strong>{item.name}</strong>{item.barcode && <small>{item.barcode}</small>}</div></div>, <span className="mono">{item.sku}</span>, item.category.name, money(item.cost ?? 0, config.currency), <strong>{money(item.price, config.currency)}</strong>, item.stock, <StockBadge {...item} />,
          <div className="row-actions"><IconButton label={'Edit ' + item.name} onClick={() => setModal({ kind: 'product', item })}><Pencil size={16} /></IconButton>{!item.archivedAt && <IconButton label={'Adjust stock for ' + item.name} onClick={() => setModal({ kind: 'stock', item })}><ArrowDownUp size={16} /></IconButton>}<IconButton label={'Stock history for ' + item.name} onClick={() => setModal({ kind: 'history', item })}><History size={16} /></IconButton><IconButton label={(item.archivedAt ? 'Restore ' : 'Archive ') + item.name} onClick={() => setModal({ kind: 'archive', item })}>{item.archivedAt ? <RotateCcw size={16} /> : <Archive size={16} />}</IconButton></div>],
      }))} />}
    </Panel>
    {modal?.kind === 'product' && <Modal title={p ? 'Edit product' : 'Add product'} close={close}>
      <AsyncForm close={close} label={p ? 'Save product' : 'Create product'} submit={async form => {
        await api('catalog:save', { id: p?.id, name: field(form, 'name'), sku: field(form, 'sku'), barcode: field(form, 'barcode'), categoryId: field(form, 'category'), supplierId: field(form, 'supplier') || null,
          price: toMinor(field(form, 'price')), cost: toMinor(field(form, 'cost')), opening: Number(field(form, 'opening')), reorderLevel: Number(field(form, 'reorder')) });
        await update(p ? 'Product updated.' : 'Product created.');
      }}>
        {config.categories.length === 0 && <p className="muted">Create a category before adding your first product. <button type="button" className="text-link" onClick={() => setModal({ kind: 'category' })}>Manage categories</button></p>}
        <div className="form-grid">
          <Field label="Product name" wide><input autoFocus name="name" defaultValue={p?.name} maxLength={120} required /></Field>
          <Field label="SKU"><input name="sku" defaultValue={p?.sku} maxLength={40} required /></Field><Field label="Barcode"><input name="barcode" defaultValue={p?.barcode ?? ''} /></Field>
          <Field label="Category"><Option name="category" defaultValue={p?.categoryId ?? ''} required><option value="" disabled>Choose category</option>{config.categories.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</Option></Field>
          <Field label="Supplier"><Option name="supplier" defaultValue={p?.supplierId ?? ''}><option value="">No supplier</option>{p?.supplier && !config.suppliers.some(s => s.id === p.supplierId) && <option value={p.supplierId ?? ''}>{p.supplier.name} (archived)</option>}{config.suppliers.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</Option></Field>
          <Field label={'Cost price (' + config.currency + ')'}><input name="cost" type="number" min="0" step="0.01" defaultValue={p?.cost == null ? '' : (p.cost / 100).toFixed(2)} required /></Field>
          <Field label={'Selling price (' + config.currency + ')'}><input name="price" type="number" min="0" step="0.01" defaultValue={p ? (p.price / 100).toFixed(2) : ''} required /></Field>
          {!p && <Field label="Opening stock"><input name="opening" type="number" min="0" max="1000000" defaultValue="0" required /></Field>}
          <Field label="Reorder level"><input name="reorder" type="number" min="0" max="1000000" defaultValue={p?.reorderLevel ?? 5} required /></Field>
        </div>
      </AsyncForm>
    </Modal>}
    {modal?.kind === 'category' && <Modal title="Product categories" close={close}><AsyncForm close={close} label="Add category" submit={async form => { await api('catalog:category', { name: field(form, 'name') }); await update('Category created.'); }}>
      <div className="category-pills">{config.categories.map(item => <Badge key={item.id}>{item.name}</Badge>)}</div>
      <Field label="New category name"><input name="name" maxLength={120} required autoFocus /></Field>
    </AsyncForm></Modal>}
    {modal?.kind === 'stock' && p && <Modal title="Adjust stock" description={p.name + ' · Current balance: ' + p.stock} close={close}><AsyncForm close={close} label="Record adjustment" submit={async form => {
      await api('catalog:stock', { id: p.id, delta: Number(field(form, 'delta')), note: field(form, 'note') }); await update('Stock adjusted.');
    }}><div className="form-grid"><Field label="Units to add or remove" wide><input autoFocus type="number" name="delta" required placeholder="Example: -3" /></Field><Field label="Reason" wide><input name="note" maxLength={120} required /></Field></div></AsyncForm></Modal>}
    {modal?.kind === 'history' && p && <MovementHistory product={p} close={close} />}
    {modal?.kind === 'archive' && p && <Confirmation title={(p.archivedAt ? 'Restore ' : 'Archive ') + p.name + '?'} description={p.archivedAt ? 'Make this product available for sale again.' : 'Remove this product from the active catalog. Past invoices and stock movements are preserved.'} action={async () => { await api('catalog:archive', { id: p.id, archived: !p.archivedAt }); await update(p.archivedAt ? 'Product restored.' : 'Product archived.'); }} close={close} danger={!p.archivedAt} />}
  </>;
}
