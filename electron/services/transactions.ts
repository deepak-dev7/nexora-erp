import { type Prisma } from '#prisma-client';
import { maximumMoney, type Parsed } from '../../shared/contracts';
import { saleTotals } from '../../shared/format';
import { audit, dateBounds, invariant, type DB, type Tx, type createWriter } from './database';
import { moveStock } from './catalog';

export const saleSummary = {
  customer: { select: { id: true, name: true } },
  cashier: { select: { name: true } },
  payment: true,
  _count: { select: { items: true } },
} as const;

export const saleDetail = {
  ...saleSummary,
  items: { select: { id: true, productId: true, name: true, sku: true, categoryName: true, quantity: true, unitPrice: true, net: true } },
} as const;

export type Invoice = Prisma.SaleGetPayload<{ include: typeof saleDetail }>;
export type Actor = { id: string; roleCode: string };

function uniqueLines(lines: { productId: string }[]) {
  invariant(new Set(lines.map(line => line.productId)).size === lines.length, 'Add each product only once.');
}

export async function recordSale(tx: Tx, userId: string, input: Parsed<'sales:checkout'>, createdAt?: Date) {
  const existing = await tx.sale.findUnique({ where: { requestId: input.requestId }, include: saleDetail });
  if (existing) {
    invariant(existing.cashierId === userId && existing.total === input.expectedTotal && existing.customerId === input.customerId &&
      existing.discount === input.discount && existing.payment?.method === input.method && existing.items.length === input.lines.length &&
      input.lines.every(line => existing.items.some(item => item.productId === line.productId && item.quantity === line.quantity)),
    'This checkout request already belongs to another transaction.');
    return existing;
  }
  uniqueLines(input.lines);
  const customer = input.customerId ? await tx.customer.findUnique({ where: { id: input.customerId } }) : null;
  invariant(!input.customerId || (customer && !customer.archivedAt), 'Choose an active customer.');
  const config = await tx.setting.findUniqueOrThrow({ where: { id: 1 } });
  const products = await tx.product.findMany({ where: { id: { in: input.lines.map(line => line.productId) }, archivedAt: null }, include: { category: true } });
  const lines = input.lines.map(line => {
    const product = products.find(p => p.id === line.productId);
    invariant(product, 'A product in the cart is unavailable.');
    invariant(product.stock >= line.quantity, 'Insufficient stock for ' + product.name + '. Available: ' + product.stock + '.');
    return { ...line, name: product.name, sku: product.sku, categoryName: product.category.name, unitPrice: product.price, unitCost: product.cost };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  invariant(input.discount <= subtotal, 'The discount cannot exceed the subtotal.');
  const totals = saleTotals(subtotal, input.discount, config.taxBps);
  invariant(totals.total <= maximumMoney && subtotal <= maximumMoney, 'The sale exceeds the supported transaction limit.');
  invariant(totals.total === input.expectedTotal, 'The payable amount changed. Refresh the cart and confirm the new amount.');

  const sequence = await tx.setting.update({ where: { id: 1 }, data: { nextInvoice: { increment: 1 } } });
  const invoice = config.prefix + '-' + String(sequence.nextInvoice - 1).padStart(6, '0');
  // Allocate discounts by rounding the cumulative share so line totals sum to net sales.
  // BigInt keeps the intermediate multiplication exact even near the transaction limit.
  let runningGross = 0n;
  let allocated = 0n;
  const items = lines.map(line => {
    const gross = line.unitPrice * line.quantity;
    runningGross += BigInt(gross);
    const discounted = subtotal ? (runningGross * BigInt(input.discount) + BigInt(Math.floor(subtotal / 2))) / BigInt(subtotal) : 0n;
    const net = gross - Number(discounted - allocated);
    allocated = discounted;
    return { ...line, net };
  });
  const sale = await tx.sale.create({
    data: {
      invoice, requestId: input.requestId, customerId: input.customerId, cashierId: userId, createdAt,
      customerSnapshot: JSON.stringify(customer ? { name: customer.name, phone: customer.phone, address: customer.address } : { name: 'Walk-in customer' }),
      businessSnapshot: JSON.stringify({ name: config.business, address: config.address, contact: config.contact }),
      currency: config.currency, taxBps: config.taxBps, subtotal, discount: input.discount, tax: totals.tax, total: totals.total,
      items: { create: items }, payment: { create: { method: input.method, amount: totals.total, createdAt } },
    },
    include: saleDetail,
  });
  for (const line of lines) await moveStock(tx, { productId: line.productId, userId, delta: -line.quantity, kind: 'SALE', saleId: sale.id, note: invoice, createdAt });
  await audit(tx, userId, 'Completed sale', 'Sale', sale.id, invoice, createdAt);
  return sale;
}

export async function receivePurchase(tx: Tx, userId: string, id: string, receivedAt = new Date()) {
  const changed = await tx.purchase.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'RECEIVED', receivedAt } });
  invariant(changed.count === 1, 'This purchase has already been received or is unavailable.');
  const purchase = await tx.purchase.findUniqueOrThrow({ where: { id }, include: { items: { include: { product: true } } } });
  for (const item of purchase.items) {
    invariant(!item.product.archivedAt, 'Restore ' + item.name + ' before receiving this purchase.');
    await moveStock(tx, { productId: item.productId, userId, kind: 'PURCHASE', delta: item.quantity, purchaseId: id, note: purchase.number, createdAt: receivedAt });
    await tx.product.update({ where: { id: item.productId }, data: { cost: item.unitCost } });
  }
  await audit(tx, userId, 'Received purchase', 'Purchase', id, purchase.number, receivedAt);
  return { id, number: purchase.number };
}

export function transactions(db: DB, write: ReturnType<typeof createWriter>) {
  async function sales(actor: Actor, filters: Parsed<'sales:list'>) {
    const query = filters.search.toLowerCase();
    const records = await db.sale.findMany({
      where: { createdAt: dateBounds(filters), cashierId: actor.roleCode === 'CASHIER' ? actor.id : undefined },
      include: saleSummary, orderBy: [{ createdAt: 'desc' }, { invoice: 'desc' }],
    });
    return records.filter(sale => !query || [sale.invoice, sale.cashier.name, (JSON.parse(sale.customerSnapshot) as { name: string }).name].some(value => value.toLowerCase().includes(query)));
  }

  async function detail(actor: Actor, id: string) {
    const sale = await db.sale.findFirst({ where: { id, cashierId: actor.roleCode === 'CASHIER' ? actor.id : undefined }, include: saleDetail });
    invariant(sale, 'This transaction is unavailable.');
    return sale;
  }

  async function cancel(userId: string, { id, reason }: Parsed<'sales:cancel'>) {
    return write(async tx => {
      const changed = await tx.sale.updateMany({ where: { id, status: 'COMPLETED' }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      invariant(changed.count === 1, 'This sale has already been cancelled or is unavailable.');
      const sale = await tx.sale.findUniqueOrThrow({ where: { id }, include: { items: true } });
      for (const item of sale.items) await moveStock(tx, { productId: item.productId, userId, delta: item.quantity, kind: 'RETURN', saleId: id, note: sale.invoice });
      await tx.payment.update({ where: { saleId: id }, data: { reversedAt: sale.cancelledAt } });
      await audit(tx, userId, 'Cancelled sale', 'Sale', id, sale.invoice + ' · ' + reason);
    });
  }

  async function purchase(userId: string, { supplierId, lines }: Parsed<'purchases:create'>) {
    return write(async tx => {
      uniqueLines(lines);
      const supplier = await tx.supplier.findUnique({ where: { id: supplierId } });
      invariant(supplier && !supplier.archivedAt, 'Choose an active supplier.');
      const selected = await tx.product.findMany({ where: { id: { in: lines.map(line => line.productId) }, archivedAt: null } });
      invariant(selected.length === lines.length, 'One or more products are unavailable.');
      const total = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
      invariant(total <= maximumMoney, 'The purchase exceeds the supported transaction limit.');
      const { nextOrder } = await tx.setting.update({ where: { id: 1 }, data: { nextOrder: { increment: 1 } } });
      const number = 'PO-' + String(nextOrder - 1).padStart(6, '0');
      const order = await tx.purchase.create({ data: { number, supplierId, userId, total, items: { create: lines.map(line => ({ ...line, name: selected.find(product => product.id === line.productId)!.name })) } } });
      await audit(tx, userId, 'Created purchase', 'Purchase', order.id, number);
      return { id: order.id, number };
    });
  }

  return {
    checkout: (userId: string, input: Parsed<'sales:checkout'>) => write(tx => recordSale(tx, userId, input)),
    sales, detail, cancel, purchase,
    receive: (userId: string, id: string) => write(tx => receivePurchase(tx, userId, id)),
    purchases: () => db.purchase.findMany({ include: { supplier: { select: { name: true } }, items: true }, orderBy: { createdAt: 'desc' } }),
  };
}
