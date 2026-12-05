import { useState } from 'react';
import { ChartNoAxesCombined, Download, Plus, Printer, Wallet } from 'lucide-react';
import { expenseCategories, methods, reportTypes } from '../../shared/business';
import { money, paymentName, toMinor } from '../../shared/format';
import { api, message, useQuery } from '../api';
import { useWorkspace } from '../context';
import { AsyncForm, Badge, Button, DateFilter, ErrorState, Field, Loading, Modal, Option, PageHeader, Panel, SearchBox, Table, dateLabel, dateValue, field, matches, periodRange } from '../components/ui';

export function Expenses() {
  const { config, notify } = useWorkspace();
  const [range, setRange] = useState(periodRange('This month'));
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [modal, setModal] = useState(false);
  const query = useQuery('expenses:list', range);
  const records = query.data?.filter(record => (!category || record.category === category) && matches(search, record.title, record.description, record.user.name)) ?? [];
  return <>
    <PageHeader title="Expenses" description="Record operating costs and track where money is spent." actions={<><DateFilter initial="This month" range={range} setRange={setRange} /><Button variant="primary" onClick={() => setModal(true)}><Plus size={17} /> Record expense</Button></>} />
    <div className="summary-strip inventory-summary"><div><Wallet size={17} /><span>Displayed expenses</span><strong>{money(records.reduce((sum, item) => sum + item.amount, 0), config.currency)}</strong></div><div><span>Expense records</span><strong>{records.length}</strong></div></div>
    <Panel><div className="table-toolbar"><SearchBox value={search} onChange={setSearch} label="Search expenses" placeholder="Search title, notes, or user…" /><Option aria-label="Expense category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{expenseCategories.map(item => <option key={item}>{item}</option>)}</Option></div>
      {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !query.data && <Loading />}
      {query.data && <Table headers={['Expense', 'Category', 'Date', 'Payment method', 'Recorded by', 'Amount']} rows={records.map(item => ({ key: item.id, cells: [
        <div className="stack"><strong>{item.title}</strong>{item.description && <small>{item.description}</small>}</div>, <Badge>{item.category}</Badge>, dateLabel(item.date), paymentName(item.method), item.user.name, <strong>{money(item.amount, item.currency)}</strong>,
      ] }))} />}
    </Panel>
    {modal && <Modal title="Record operating expense" close={() => setModal(false)}><AsyncForm label="Save expense" close={() => setModal(false)} submit={async form => {
      await api('expenses:create', { title: field(form, 'title'), category: field(form, 'category') as typeof expenseCategories[number], amount: toMinor(field(form, 'amount')), date: field(form, 'date'), description: field(form, 'description'), method: field(form, 'method') as typeof methods[number] });
      query.refresh(); notify('Expense recorded.');
    }}><div className="form-grid">
      <Field label="Title" wide><input name="title" autoFocus maxLength={120} required /></Field>
      <Field label="Category"><Option name="category">{expenseCategories.map(item => <option key={item}>{item}</option>)}</Option></Field>
      <Field label={'Amount (' + config.currency + ')'}><input type="number" name="amount" min="0.01" step="0.01" required /></Field>
      <Field label="Expense date"><input type="date" name="date" defaultValue={dateValue()} required /></Field>
      <Field label="Payment method"><Option name="method">{methods.map(item => <option key={item} value={item}>{paymentName(item)}</option>)}</Option></Field>
      <Field label="Description" wide><textarea name="description" rows={3} maxLength={600} /></Field>
    </div></AsyncForm></Modal>}
  </>;
}

const definitions: Record<typeof reportTypes[number], string> = {
  'Daily Sales': 'Completed transactions by day, with net sales, tax and payments shown separately.',
  'Monthly Revenue': 'Completed transactions grouped by month within the selected dates.',
  'Inventory Valuation': 'Current active stock valued at each product’s current unit cost.',
  'Low Stock': 'Current active products at or below their reorder level.',
  'Best Sellers': 'Products ranked by units sold, with discounts allocated to the sale lines.',
  'Expenses': 'Operating expenses by the date recorded on each expense.',
  'Gross Profit': 'Net sales excluding tax, less the unit costs recorded when each sale completed.',
  'Net Operating Profit': 'Gross profit less the operating expenses in the selected dates.',
  'Customer Purchases': 'Completed purchases by registered customers, ranked by net sales.',
};

export function Reports() {
  const { notify } = useWorkspace();
  const [range, setRange] = useState(periodRange('This month'));
  const [type, setType] = useState<typeof reportTypes[number]>('Daily Sales');
  const [busy, setBusy] = useState(false);
  const input = { ...range, type };
  const query = useQuery('reports:read', input);
  const alwaysCurrent = type === 'Inventory Valuation' || type === 'Low Stock';
  async function exportData(format: 'csv' | 'print') {
    setBusy(true);
    try { if (await api('reports:export', { ...input, format })) notify(format === 'csv' ? 'Report CSV saved.' : 'Report sent to printer.'); }
    catch (err) { notify(message(err), true); }
    finally { setBusy(false); }
  }
  return <>
    <PageHeader title="Reports" description="Analyze your sales, stock, expenses, and profitability." actions={<><Button onClick={() => void exportData('print')} disabled={busy || query.loading || Boolean(query.error)}><Printer size={16} /> Print report</Button><Button variant="primary" onClick={() => void exportData('csv')} disabled={busy || query.loading || Boolean(query.error)}><Download size={16} /> Export CSV</Button></>} />
    <div className="reports-layout"><Panel title="Report library"><div className="report-options">{reportTypes.map(item => <button key={item} aria-pressed={type === item} onClick={() => setType(item)}><ChartNoAxesCombined size={16} />{item}</button>)}</div></Panel>
      <Panel title={type} subtitle={definitions[type]} actions={alwaysCurrent ? <Badge tone="indigo">Current stock</Badge> : <DateFilter initial="This month" range={range} setRange={setRange} />}>
        {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && <Loading />}
        {!query.loading && query.data && <Table headers={query.data.headers} rows={query.data.rows.map((row, index) => ({ key: String(index), cells: row }))} />}
      </Panel>
    </div>
  </>;
}
