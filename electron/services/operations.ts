import { parseISO } from 'date-fns';
import { type Parsed } from '../../shared/contracts';
import { audit, dateBounds, invariant, type DB, type createWriter } from './database';
import { saleSummary } from './transactions';

const linkCustomer = { sales: { where: { status: 'COMPLETED' as const }, select: { subtotal: true, discount: true, total: true } } };

export function operations(db: DB, write: ReturnType<typeof createWriter>) {
  async function customers() {
    const list = await db.customer.findMany({ include: linkCustomer, orderBy: { name: 'asc' } });
    return list.map(({ sales, ...contact }) => ({ ...contact, totalSpent: sales.reduce((sum, sale) => sum + sale.total, 0), orders: sales.length }));
  }

  async function customer(id: string) {
    const contact = await db.customer.findUniqueOrThrow({ where: { id }, include: { sales: { include: saleSummary, orderBy: { createdAt: 'desc' } } } });
    const paid = contact.sales.filter(sale => sale.status === 'COMPLETED');
    const totalSpent = paid.reduce((sum, sale) => sum + sale.total, 0);
    return { ...contact, totalSpent, orders: paid.length, average: paid.length ? Math.round(totalSpent / paid.length) : 0 };
  }

  async function saveCustomer(userId: string, { id, ...fields }: Parsed<'customers:save'>) {
    return write(async tx => {
      const customer = id ? await tx.customer.update({ where: { id }, data: fields }) : await tx.customer.create({ data: fields });
      await audit(tx, userId, id ? 'Updated customer' : 'Created customer', 'Customer', customer.id);
      return customer;
    });
  }

  async function saveSupplier(userId: string, { id, ...fields }: Parsed<'suppliers:save'>) {
    return write(async tx => {
      const supplier = id ? await tx.supplier.update({ where: { id }, data: fields }) : await tx.supplier.create({ data: fields });
      await audit(tx, userId, id ? 'Updated supplier' : 'Created supplier', 'Supplier', supplier.id);
      return supplier;
    });
  }

  async function archive(userId: string, entity: 'Customer' | 'Supplier', id: string, archived: boolean) {
    return write(async tx => {
      const data = { archivedAt: archived ? new Date() : null };
      if (entity === 'Customer') await tx.customer.update({ where: { id }, data });
      else await tx.supplier.update({ where: { id }, data });
      await audit(tx, userId, (archived ? 'Archived ' : 'Restored ') + entity.toLowerCase(), entity, id);
    });
  }

  async function expense(userId: string, input: Parsed<'expenses:create'>) {
    return write(async tx => {
      const config = await tx.setting.findUniqueOrThrow({ where: { id: 1 } });
      const expense = await tx.expense.create({ data: { ...input, date: parseISO(input.date), currency: config.currency, userId } });
      await audit(tx, userId, 'Recorded expense', 'Expense', expense.id, expense.category);
      return expense;
    });
  }

  async function reference(role: string) {
    const privileged = role !== 'CASHIER';
    const config = await db.setting.findUniqueOrThrow({ where: { id: 1 } });
    const [categories, customers, suppliers] = await Promise.all([
      db.category.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      db.customer.findMany({ where: { archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      privileged ? db.supplier.findMany({ where: { archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [],
    ]);
    return { categories, customers, suppliers, currency: config.currency, business: config.business, taxBps: config.taxBps, theme: config.theme, demo: config.demo };
  }

  return {
    customers, customer, saveCustomer, saveSupplier, archive, expense, reference,
    suppliers: () => db.supplier.findMany({ include: { _count: { select: { products: true, purchases: true } } }, orderBy: { name: 'asc' } }),
    supplier: (id: string) => db.supplier.findUniqueOrThrow({ where: { id }, include: { products: { select: { id: true, name: true, sku: true, stock: true } }, purchases: { orderBy: { createdAt: 'desc' }, include: { items: true } } } }),
    expenses: (filter: Parsed<'expenses:list'>) => db.expense.findMany({ where: { date: dateBounds(filter) }, include: { user: { select: { name: true } } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
    audit: () => db.auditLog.findMany({ include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 150 }),
    theme: (theme: string) => write(tx => tx.setting.update({ where: { id: 1 }, data: { theme }, select: { theme: true } })),
    saveSettings: (userId: string, input: Omit<Parsed<'settings:save'>, 'aiKey' | 'clearKey'>) => write(async tx => {
      const current = await tx.setting.findUniqueOrThrow({ where: { id: 1 } });
      if (current.currency !== input.currency) {
        const [sales, expenses, products, purchases] = await Promise.all([tx.sale.count(), tx.expense.count(), tx.product.count(), tx.purchase.count()]);
        invariant(sales + expenses + products + purchases === 0, 'Set the currency before recording products or financial transactions.');
      }
      const config = await tx.setting.update({ where: { id: 1 }, data: input });
      await audit(tx, userId, 'Updated business settings', 'Setting');
      return config;
    }),
  };
}
