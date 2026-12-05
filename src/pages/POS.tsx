import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Barcode, Banknote, Coffee, CreditCard, CupSoda, Leaf, Minus, Package, Plus, ScanLine, ShoppingBag, ShoppingCart, Smartphone, StickyNote, Trash2, UserPlus, Utensils } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { methods } from '../../shared/business';
import { money, paymentName, saleTotals, toMinor } from '../../shared/format';
import { api, useQuery, type Data } from '../api';
import { useWorkspace } from '../context';
import { ContactFields, contactValues } from '../components/ContactFields';
import { AsyncForm, Badge, Button, Empty, ErrorState, Field, IconButton, Loading, Modal, Option, PageHeader, Panel, SearchBox, matches } from '../components/ui';
import { SalesReceipt } from './Sales';

const productIcons = [Coffee, Utensils, CupSoda, ShoppingBag, StickyNote, Leaf];
const paymentIcons = { CASH: Banknote, UPI: Smartphone, CARD: CreditCard };
type Product = Data<'catalog:products'>[number];

export default function POS() {
  const { config, refresh, notify } = useWorkspace();
  const [params] = useSearchParams();
  const query = useQuery('catalog:products', {});
  const active = query.data?.filter(item => !item.archivedAt) ?? [];
  const [search, setSearch] = useState(params.get('search') ?? '');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customer, setCustomer] = useState('');
  const [discountText, setDiscount] = useState('');
  const [payment, setPayment] = useState<typeof methods[number]>('CASH');
  const [addCustomer, setAddCustomer] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [receipt, setReceipt] = useState<Data<'sales:checkout'>>();
  const lastRequest = useRef<{ signature: string; id: string }>(undefined);
  useEffect(() => { setSearch(params.get('search') ?? ''); }, [params]);
  const items = Object.entries(cart).map(([id, quantity]) => ({ item: active.find(product => product.id === id), quantity }));
  const subtotal = items.reduce((sum, { item, quantity }) => sum + (item?.price ?? 0) * quantity, 0);
  let discount = 0;
  let validDiscount = true;
  try { discount = discountText ? toMinor(discountText) : 0; validDiscount = discount <= subtotal; } catch { validDiscount = false; }
  const totals = saleTotals(subtotal, validDiscount ? discount : 0, config.taxBps);
  const cash = (value: number) => money(value, config.currency);
  const stockValid = items.every(({ item, quantity }) => item && item.stock >= quantity);
  const products = active.filter(item => (!category || item.categoryId === category) && matches(search, item.name, item.sku, item.barcode));
  const quantity = Object.values(cart).reduce((sum, value) => sum + value, 0);

  function add(product: Product) {
    if ((cart[product.id] ?? 0) >= product.stock) { notify('Insufficient stock for ' + product.name + '.', true); return; }
    setCart(current => ({ ...current, [product.id]: Math.min(product.stock, (current[product.id] ?? 0) + 1, 10_000) }));
  }
  function reduce(id: string, remove = false) {
    setCart(current => {
      const { [id]: prior, ...remaining } = current;
      return !remove && prior > 1 ? { ...remaining, [id]: prior - 1 } : remaining;
    });
  }
  function scan(event: FormEvent) {
    event.preventDefault();
    const matched = active.find(item => item.barcode === barcode.trim() || item.sku.toLowerCase() === barcode.trim().toLowerCase());
    if (matched) { add(matched); setBarcode(''); }
    else notify('No active product matches that barcode or SKU.', true);
  }
  async function complete() {
    const draft = { customerId: customer || null, lines: Object.entries(cart).map(([productId, quantity]) => ({ productId, quantity })), discount, method: payment, expectedTotal: totals.total, received: true as const };
    const signature = JSON.stringify(draft);
    if (lastRequest.current?.signature !== signature) lastRequest.current = { signature, id: crypto.randomUUID() };
    try {
      const sale = await api('sales:checkout', { ...draft, requestId: lastRequest.current.id });
      lastRequest.current = undefined;
      setCart({}); setCustomer(''); setDiscount(''); setReceipt(sale); query.refresh();
      notify('Sale completed · ' + sale.invoice);
    } catch (error) { query.refresh(); await refresh(); throw error; }
  }

  return <>
    <PageHeader title="Point of Sale" description="Scan a barcode or select products to start a new sale." actions={<Badge tone="indigo"><ScanLine size={14} /> Barcode scanner ready</Badge>} />
    <div className="pos-layout">
      <Panel className="pos-catalog" title="Product catalog" subtitle={products.length + ' products available to browse'}>
        <div className="pos-tools"><SearchBox value={search} onChange={setSearch} label="Search POS catalog" placeholder="Search product, SKU or barcode…" />
          <form onSubmit={scan} className="barcode-form"><label className="search-box"><Barcode size={18} /><input aria-label="Scan barcode or SKU" value={barcode} onChange={event => setBarcode(event.target.value)} placeholder="Scan barcode or SKU" required /></label><Button type="submit" aria-label="Add scanned product"><Plus size={17} /></Button></form>
        </div>
        <div className="pos-categories"><Button variant={!category ? 'primary' : 'secondary'} onClick={() => setCategory('')}>All categories</Button>{config.categories.map(item => <Button key={item.id} variant={category === item.id ? 'primary' : 'secondary'} onClick={() => setCategory(item.id)}>{item.name}</Button>)}</div>
        {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !query.data && <Loading />}
        {query.data && (products.length ? <div className="pos-products">{products.map(item => {
          const index = Math.max(0, config.categories.findIndex(value => value.id === item.categoryId)) % productIcons.length;
          const Icon = productIcons[index];
          return <button className="pos-product" type="button" key={item.id} onClick={() => add(item)} disabled={!item.stock}>
            <div className={'product-illustration tone-' + index}><Icon size={29} strokeWidth={1.5} /><small>{item.stock ? item.stock + ' in stock' : 'Out of stock'}</small></div>
            <div className="pos-product-info"><strong>{item.name}</strong><small>{item.sku}</small><div><b>{cash(item.price)}</b><span><Plus size={15} /></span></div></div>
          </button>;
        })}</div> : <Empty title="No matching products" description="Try a different name, SKU, barcode, or category." />)}
      </Panel>
      <Panel title="Current sale" subtitle={quantity + ' ' + (quantity === 1 ? 'item' : 'items')} className="pos-cart" actions={<span className="metric-icon indigo"><ShoppingCart size={19} /></span>}>
        <div className="cart-list">{items.length ? items.map(({ item, quantity: qty }, index) => item ? <div className="cart-item" key={item.id}>
          <span className="cart-icon"><Package size={17} /></span><div className="stack"><strong>{item.name}</strong><small>{cash(item.price)} each</small><div className="quantity"><IconButton label={'Remove one ' + item.name} onClick={() => reduce(item.id)}><Minus size={14} /></IconButton><b>{qty}</b><IconButton label={'Add one ' + item.name} disabled={qty >= item.stock || qty >= 10_000} onClick={() => add(item)}><Plus size={14} /></IconButton></div></div>
          <div className="cart-item-total"><strong>{cash(item.price * qty)}</strong><IconButton label={'Remove ' + item.name + ' from cart'} onClick={() => reduce(item.id, true)}><Trash2 size={16} /></IconButton></div>
        </div> : <p className="muted" key={index}>A cart product is unavailable. <button type="button" className="text-link" onClick={() => reduce(Object.keys(cart)[index], true)}>Remove</button></p>) : <Empty title="Your cart is empty" description="Add products from the catalog." />}</div>
        <div className="cart-details">
          <div className="cart-customer"><Field label="Customer"><Option value={customer} onChange={event => setCustomer(event.target.value)}><option value="">Walk-in customer</option>{config.customers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Option></Field><IconButton label="Add customer" onClick={() => setAddCustomer(true)}><UserPlus size={18} /></IconButton></div>
          <Field label={'Discount (' + config.currency + ')'}><input type="number" min="0" step="0.01" placeholder="0.00" value={discountText} onChange={event => setDiscount(event.target.value)} /></Field>
          {!validDiscount && <ErrorState error="The discount must be between zero and the subtotal." />}
          {!stockValid && <ErrorState error="Stock has changed. Adjust the quantities in your cart." />}
          <div className="field"><span>Payment method</span><div className="payment-buttons">{methods.map(method => { const Icon = paymentIcons[method]; return <Button key={method} aria-pressed={method === payment} onClick={() => setPayment(method)}><Icon size={17} />{paymentName(method)}</Button>; })}</div></div>
          <dl className="cart-totals"><div><dt>Subtotal</dt><dd>{cash(subtotal)}</dd></div><div><dt>Discount</dt><dd>{cash(validDiscount ? discount : 0)}</dd></div><div><dt>Tax ({config.taxBps / 100}%)</dt><dd>{cash(totals.tax)}</dd></div><div className="cart-grand"><dt>Total payable</dt><dd>{cash(totals.total)}</dd></div></dl>
          <Button variant="primary" className="checkout-button" disabled={!items.length || !validDiscount || !stockValid} onClick={() => setConfirm(true)}><ShoppingCart size={17} /> Review checkout</Button>
        </div>
      </Panel>
    </div>
    {addCustomer && <Modal title="Add customer" close={() => setAddCustomer(false)}><AsyncForm close={() => setAddCustomer(false)} label="Add customer" submit={async values => {
      const saved = await api('customers:save', contactValues(values)); await refresh(); setCustomer(saved.id); notify('Customer added to this sale.');
    }}><ContactFields /></AsyncForm></Modal>}
    {confirm && <Modal title="Confirm checkout" description={quantity + ' units · ' + paymentName(payment) + ' · ' + cash(totals.total)} close={() => setConfirm(false)}><AsyncForm close={() => setConfirm(false)} label="Complete sale" submit={complete}><label className="checkbox-line"><input type="checkbox" required /> I received {cash(totals.total)} by {paymentName(payment)}.</label></AsyncForm></Modal>}
    {receipt && <SalesReceipt sale={receipt} close={() => setReceipt(undefined)} />}
  </>;
}
