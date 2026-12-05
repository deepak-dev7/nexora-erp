import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Boxes, CircleDollarSign, Package, Plus, ReceiptText, ShoppingCart, TrendingUp, TriangleAlert, Users, Wallet, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { useQuery } from '../api';
import { useWorkspace } from '../context';
import { money, paymentName } from '../../shared/format';
import { Badge, DateFilter, Empty, ErrorState, Loading, PageHeader, Panel, Table, periodRange, timeLabel } from '../components/ui';

const colors = ['#5145E5', '#8B80F7', '#31B7AB', '#F3AC59', '#5988DC', '#B7B5C3'];

function Metric({ title, value, detail, icon: Icon, tone }: { title: string; value: string | number; detail: string; icon: LucideIcon; tone: string }) {
  return <section className="metric-card"><div className="metric-top"><span className={'metric-icon ' + tone}><Icon size={20} strokeWidth={1.85} /></span><span className="metric-label">{title}</span></div><strong>{value}</strong><span className="metric-detail">{detail}</span></section>;
}

function Trend({ currency, trend, monthly }: { currency: string; trend: { date: string; revenue: number; expenses: number; orders: number }[]; monthly: typeof trend }) {
  const [mode, setMode] = useState<'revenue' | 'sales' | 'monthly'>('revenue');
  const isSales = mode === 'sales';
  const rows = mode === 'monthly' ? monthly : trend;
  const tick = (key: string) => format(parseISO(key.length === 7 ? key + '-01' : key), key.length === 7 ? 'MMM yy' : 'd MMM');
  const shortCash = new Intl.NumberFormat('en-IN', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 });
  return <Panel className="trend-panel" title={isSales ? 'Sales activity' : 'Revenue & expenses'} subtitle={isSales ? 'Completed transactions by period' : 'Net sales and recorded operating expenses'} actions={
    <div className="segmented" aria-label="Chart view">{([{ id: 'revenue', label: 'Trend' }, { id: 'sales', label: 'Sales' }, { id: 'monthly', label: 'Monthly' }] as const).map(item => <button key={item.id} aria-pressed={item.id === mode} onClick={() => setMode(item.id)}>{item.label}</button>)}</div>
  }>
    <div className="chart-legend"><span><i style={{ background: colors[0] }} />{isSales ? 'Transactions' : 'Net sales'}</span>{!isSales && <span><i style={{ background: '#22A99A' }} />Expenses</span>}</div>
    {rows.length === 0 ? <Empty title="No activity in this period" /> : <div className="chart-frame" aria-label={isSales ? 'Completed sales chart' : 'Net sales and expenses chart'}>
      <ResponsiveContainer width="100%" height="100%"><AreaChart data={rows} margin={{ top: 12, right: 18, bottom: 0, left: 0 }}>
        <defs><linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#766AF3" stopOpacity={0.21} /><stop offset="100%" stopColor="#766AF3" stopOpacity={0.018} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
        <XAxis dataKey="date" tickFormatter={tick} minTickGap={23} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} dy={7} />
        <YAxis width={62} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={value => isSales ? String(value) : shortCash.format(value / 100)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <Tooltip labelFormatter={key => tick(String(key))} formatter={value => isSales ? String(value) : money(Number(value), currency)} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, fontSize: 12 }} labelStyle={{ color: 'var(--text)' }} />
        <Area name={isSales ? 'Transactions' : 'Net sales'} type="monotone" dataKey={isSales ? 'orders' : 'revenue'} stroke={colors[0]} strokeWidth={2.65} fill="url(#revenue-fill)" isAnimationActive={false} activeDot={{ r: 5 }} />
        {!isSales && <Area name="Expenses" type="monotone" dataKey="expenses" stroke="#22A99A" strokeWidth={2} strokeDasharray="4 4" fill="none" isAnimationActive={false} />}
      </AreaChart></ResponsiveContainer>
    </div>}
  </Panel>;
}

function Breakdown({ rows, currency }: { rows: { name: string; value: number }[]; currency: string }) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  let start = 0;
  const gradient = rows.map((row, i) => {
    const next = start + (total ? row.value / total * 100 : 0);
    const part = colors[i % colors.length] + ' ' + start + '% ' + next + '%';
    start = next;
    return part;
  }).join(', ');
  return total > 0 ? <div className="breakdown"><div className="donut" style={{ background: 'conic-gradient(' + gradient + ')' }} aria-hidden="true"><div><strong>{rows.length}</strong><small>Categories</small></div></div>
    <div className="breakdown-legend">{rows.map((row, index) => <div key={row.name}><span><i style={{ background: colors[index % colors.length] }} />{row.name}</span><strong title={money(row.value, currency)}>{Math.round(row.value / total * 100)}%</strong></div>)}</div>
  </div> : <Empty title="No category sales" description="Completed sales will appear here." />;
}

export default function Overview() {
  const { user } = useWorkspace();
  const [range, setRange] = useState(periodRange('Last 7 days'));
  const query = useQuery('dashboard:read', range);
  const d = query.data;
  const cash = (n: number) => money(n, d?.currency);
  return <>
    <PageHeader title="Overview" description="Track sales, inventory, and financial activity across your business." actions={<><DateFilter range={range} setRange={setRange} />{user.roleCode === 'ADMIN'
      ? <Link className="button button-primary" to="/pos"><ShoppingCart size={16} /> Open POS</Link>
      : <Link className="button button-primary" to="/products?add=product"><Plus size={16} /> Add product</Link>}</>} />
    {query.error && <ErrorState error={query.error} retry={query.refresh} />}
    {!d && query.loading && <Loading />}
    {d && <>
      <div className="metric-grid" aria-busy={query.loading}>
        <Metric title="Total revenue" value={cash(d.metrics.revenue)} detail="Net sales in selected period" icon={CircleDollarSign} tone="indigo" />
        <Metric title="Today’s sales" value={cash(d.today.revenue)} detail={d.today.orders + ' completed transactions today'} icon={ReceiptText} tone="teal" />
        <Metric title="Gross profit" value={cash(d.metrics.gross)} detail="Net sales less cost of goods" icon={TrendingUp} tone="green" />
        <Metric title="Low-stock products" value={d.lowCount} detail="At or below reorder level" icon={TriangleAlert} tone="amber" />
      </div>
      <div className="summary-strip">
        {[{ label: 'Total products', value: d.productCount, icon: Boxes }, { label: 'Total customers', value: d.customerCount, icon: Users },
          { label: 'Operating expenses', value: cash(d.metrics.expenses), icon: Wallet }, { label: 'Net operating profit', value: cash(d.metrics.net), icon: d.metrics.net < 0 ? ArrowDownRight : ArrowUpRight }].map(item => <div key={item.label}><item.icon size={17} /><span>{item.label}</span><strong>{item.value}</strong></div>)}
      </div>
      <div className="overview-grid charts-row"><Trend currency={d.currency} trend={d.trend} monthly={d.monthly} /><Panel title="Sales by category" subtitle="Share of net sales" className="category-panel"><Breakdown rows={d.categories} currency={d.currency} /></Panel></div>
      <div className="overview-grid">
        <Panel title="Recent transactions" subtitle="Completed sales in the selected period" actions={<Link className="text-link" to="/sales">View sales <ArrowRight size={15} /></Link>}>
          <Table compact headers={['Invoice', 'Customer', 'Payment', 'Amount']} rows={d.transactions.map(row => ({ key: row.id, cells: [<Link className="text-link" to={'/sales/' + row.id}>{row.invoice}</Link>, <div className="stack"><strong>{row.customer}</strong><small>{timeLabel(row.date)}</small></div>, row.method ? <Badge>{paymentName(row.method)}</Badge> : '—', <strong>{cash(row.total)}</strong>] }))} />
        </Panel>
        <Panel title="Low-stock alerts" subtitle="Products near or below reorder level" actions={<Link className="text-link" to="/inventory?status=low">Inventory <ArrowRight size={15} /></Link>}>
          {d.low.length ? <div className="stock-alerts">{d.low.slice(0, 4).map(row => <Link key={row.id} to={'/inventory?search=' + encodeURIComponent(row.sku)}><span className="stock-icon"><Package size={17} /></span><span className="stack"><strong>{row.name}</strong><small>{row.sku}</small></span><Badge tone={row.stock === 0 ? 'danger' : 'warning'}>{row.stock === 0 ? 'Out of stock' : row.stock + ' left'}</Badge></Link>)}</div> : <Empty title="Stock levels look good" />}
        </Panel>
      </div>
      <div className="tertiary-grid">
        <Panel title="Best-selling products" subtitle="Ranked by units sold"><Table compact headers={['Product', 'Units', 'Net sales']} rows={d.best.map(row => ({ key: row.name, cells: [row.name, row.quantity, cash(row.value)] }))} /></Panel>
        <Panel title="Payment methods" subtitle="Recorded payments including tax"><Table compact headers={['Method', 'Sales', 'Collected']} rows={d.payments.map(row => ({ key: row.name, cells: [row.name, row.quantity, cash(row.value)] }))} /></Panel>
        <Panel title="Top customers" subtitle="Ranked by net sales"><Table compact headers={['Customer', 'Net sales']} rows={d.topCustomers.map((row, index) => ({ key: index.toString(), cells: [row.name, cash(row.value)] }))} /></Panel>
      </div>
      <Panel title="Recent business activity"><Table compact headers={['Action', 'Recorded by', 'Time', 'Reference']} rows={d.activity.map(row => ({ key: row.id, cells: [row.action, row.user, timeLabel(row.date), row.details || '—'] }))} /></Panel>
    </>}
  </>;
}
