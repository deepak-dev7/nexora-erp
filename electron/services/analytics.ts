import { addDays, addMonths, differenceInCalendarDays, format, parseISO, startOfMonth } from 'date-fns';
import { type Parsed } from '../../shared/contracts';
import { paymentName } from '../../shared/format';
import { day, dateBounds, type DB } from './database';

type Range = Parsed<'dashboard:read'>;
type Metrics = { revenue: number; tax: number; collected: number; discount: number; cost: number; gross: number; expenses: number; net: number; orders: number };
type Cell = string | number;
export type Report = { title: string; headers: string[]; rows: Cell[][] };

function sumBy<T>(records: T[], value: (item: T) => number) {
  return records.reduce((sum, item) => sum + value(item), 0);
}

function ranked<T>(records: T[], key: (item: T) => string, label: (item: T) => string, value: (item: T) => number, quantity: (item: T) => number = () => 1) {
  const groups = new Map<string, { name: string; value: number; quantity: number }>();
  for (const item of records) {
    const id = key(item);
    const group = groups.get(id) ?? { name: label(item), value: 0, quantity: 0 };
    group.value += value(item);
    group.quantity += quantity(item);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

const detailedSale = { items: true, payment: true, customer: { select: { name: true } }, cashier: { select: { name: true } } } as const;
type AnalyticSale = Awaited<ReturnType<typeof loadSales>>[number];
function loadSales(db: DB, range: Range) {
  return db.sale.findMany({ where: { status: 'COMPLETED', createdAt: dateBounds(range) }, include: detailedSale, orderBy: [{ createdAt: 'desc' }, { invoice: 'desc' }] });
}

function calculate(sales: AnalyticSale[], expenses: { amount: number }[]): Metrics {
  const revenue = sumBy(sales, sale => sale.subtotal - sale.discount);
  const cost = sumBy(sales, sale => sumBy(sale.items, item => item.unitCost * item.quantity));
  const operating = sumBy(expenses, expense => expense.amount);
  return {
    revenue, tax: sumBy(sales, sale => sale.tax), collected: sumBy(sales, sale => sale.payment?.amount ?? 0),
    discount: sumBy(sales, sale => sale.discount), cost, gross: revenue - cost, expenses: operating,
    net: revenue - cost - operating, orders: sales.length,
  };
}

function series(sales: AnalyticSale[], expenses: { date: Date; amount: number }[], unit: 'daily' | 'monthly', range?: Range) {
  const group = new Map<string, { date: string; revenue: number; expenses: number; orders: number; tax: number; payments: number; cost: number }>();
  const part = unit === 'daily' ? 'yyyy-MM-dd' : 'yyyy-MM';
  function get(key: string) {
    const row = group.get(key) ?? { date: key, revenue: 0, expenses: 0, orders: 0, tax: 0, payments: 0, cost: 0 };
    group.set(key, row);
    return row;
  }
  if (range) {
    const first = parseISO(range.from);
    const last = parseISO(range.to);
    const next = unit === 'daily' ? addDays : addMonths;
    for (let cursor = unit === 'daily' ? first : startOfMonth(first); cursor <= last; cursor = next(cursor, 1)) get(format(cursor, part));
  }
  for (const sale of sales) {
    const row = get(format(sale.createdAt, part));
    row.revenue += sale.subtotal - sale.discount;
    row.tax += sale.tax;
    row.payments += sale.payment?.amount ?? 0;
    row.cost += sumBy(sale.items, item => item.unitCost * item.quantity);
    row.orders++;
  }
  for (const expense of expenses) get(format(expense.date, part)).expenses += expense.amount;
  return [...group.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function analytics(db: DB) {
  async function snapshot(range: Range) {
    const [sales, expenses, products, customerCount, activity, settings, todaySales] = await db.$transaction([
      loadSales(db, range),
      db.expense.findMany({ where: { date: dateBounds(range) }, include: { user: { select: { name: true } } }, orderBy: { date: 'desc' } }),
      db.product.findMany({ where: { archivedAt: null }, select: { id: true, name: true, sku: true, cost: true, stock: true, reorderLevel: true, category: { select: { name: true } } }, orderBy: { name: 'asc' } }),
      db.customer.count({ where: { archivedAt: null } }),
      db.auditLog.findMany({ where: { createdAt: dateBounds(range), entity: { in: ['Sale', 'Product', 'Purchase', 'Expense'] } }, include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 8 }),
      db.setting.findUniqueOrThrow({ where: { id: 1 } }),
      db.sale.aggregate({ where: { status: 'COMPLETED', createdAt: dateBounds({ from: day(new Date()), to: day(new Date()) }) }, _sum: { subtotal: true, discount: true }, _count: true }),
    ]);
    const items = sales.flatMap(sale => sale.items);
    const customers = sales.filter(sale => sale.customer);
    const low = products.filter(p => p.stock <= p.reorderLevel).sort((a, b) => a.stock - b.stock);
    return {
      sales, expenses, products, customerCount, activity, currency: settings.currency, low,
      metrics: calculate(sales, expenses),
      today: { revenue: (todaySales._sum.subtotal ?? 0) - (todaySales._sum.discount ?? 0), orders: todaySales._count },
      best: ranked(items, i => i.productId, i => i.name, i => i.net, i => i.quantity).sort((a, b) => b.quantity - a.quantity || b.value - a.value),
      categories: ranked(items, i => i.categoryName, i => i.categoryName, i => i.net, i => i.quantity),
      customers: ranked(customers, sale => sale.customerId!, sale => sale.customer!.name, sale => sale.subtotal - sale.discount),
      payments: ranked(sales.filter(sale => sale.payment), sale => sale.payment!.method, sale => paymentName(sale.payment!.method), sale => sale.payment!.amount),
    };
  }

  async function dashboard(range: Range) {
    const data = await snapshot(range);
    const days = differenceInCalendarDays(parseISO(range.to), parseISO(range.from));
    return {
      currency: data.currency, metrics: data.metrics, today: data.today,
      trend: series(data.sales, data.expenses, days > 90 ? 'monthly' : 'daily', days < 2_000 ? range : undefined),
      monthly: series(data.sales, data.expenses, 'monthly', days < 2_000 ? range : undefined),
      best: data.best.slice(0, 6), categories: data.categories, payments: data.payments, topCustomers: data.customers.slice(0, 6),
      productCount: data.products.length, customerCount: data.customerCount, lowCount: data.low.length,
      low: data.low.slice(0, 6).map(({ id, name, sku, stock, reorderLevel }) => ({ id, name, sku, stock, reorderLevel })),
      transactions: data.sales.slice(0, 6).map(sale => ({
        id: sale.id, invoice: sale.invoice, customer: sale.customer?.name ?? 'Walk-in customer',
        date: sale.createdAt, total: sale.total, method: sale.payment?.method,
      })),
      activity: data.activity.map(entry => ({ id: entry.id, action: entry.action, user: entry.user.name, date: entry.createdAt, details: entry.details })),
    };
  }

  async function report({ from, to, type }: Parsed<'reports:read'>): Promise<Report> {
    const data = await snapshot({ from, to });
    const cash = (amount: number) => (amount / 100).toFixed(2);
    const currency = ' (' + data.currency + ')';
    const build = (headers: string[], rows: Cell[][]): Report => ({ title: type, headers, rows });
    switch (type) {
      case 'Daily Sales':
      case 'Monthly Revenue':
        return build([type === 'Daily Sales' ? 'Date' : 'Month', 'Transactions', 'Net sales' + currency, 'Tax' + currency, 'Payments' + currency],
          series(data.sales, [], type === 'Daily Sales' ? 'daily' : 'monthly').map(row => [row.date, row.orders, cash(row.revenue), cash(row.tax), cash(row.payments)]));
      case 'Inventory Valuation':
        return build(['Product', 'SKU', 'Category', 'Units', 'Unit cost' + currency, 'Stock value' + currency], data.products.map(p => [p.name, p.sku, p.category.name, p.stock, cash(p.cost), cash(p.cost * p.stock)]));
      case 'Low Stock':
        return build(['Product', 'SKU', 'Category', 'Units', 'Reorder level', 'Reorder gap'], data.low.map(p => [p.name, p.sku, p.category.name, p.stock, p.reorderLevel, Math.max(0, p.reorderLevel - p.stock)]));
      case 'Best Sellers':
        return build(['Product', 'Units sold', 'Net sales' + currency], data.best.map(row => [row.name, row.quantity, cash(row.value)]));
      case 'Expenses':
        return build(['Date', 'Title', 'Category', 'Method', 'Amount' + currency, 'Recorded by'], data.expenses.map(e => [day(e.date), e.title, e.category, paymentName(e.method), cash(e.amount), e.user.name]));
      case 'Customer Purchases':
        return build(['Customer', 'Transactions', 'Net sales' + currency], data.customers.map(row => [row.name, row.quantity, cash(row.value)]));
      case 'Gross Profit':
      case 'Net Operating Profit': {
        const m = data.metrics;
        const rows: Cell[][] = [['Net sales', cash(m.revenue)], ['Cost of goods sold', cash(m.cost)], ['Gross profit', cash(m.gross)]];
        if (type === 'Net Operating Profit') rows.push(['Operating expenses', cash(m.expenses)], ['Net operating profit', cash(m.net)]);
        return build(['Metric', 'Amount' + currency], rows);
      }
    }
  }

  return { dashboard, report };
}
