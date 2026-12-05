import { stringify } from 'csv-stringify/sync';
import { type Channel, type Parsed, type Role } from '../../shared/contracts';
import { paymentName } from '../../shared/format';
import { authentication } from '../services/auth';
import { catalog } from '../services/catalog';
import { analytics } from '../services/analytics';
import { assistant, validateEndpoint } from '../services/assistant';
import { createWriter, day, invariant, type DB } from '../services/database';
import { operations } from '../services/operations';
import { transactions } from '../services/transactions';
import { createPdf, invoiceDocument, reportDocument, type Printable } from '../services/documents';

const admin = ['ADMIN'] as const;
const manager = ['ADMIN', 'MANAGER'] as const;
const cashier = ['ADMIN', 'CASHIER'] as const;

export type Desktop = {
  save: (name: string, extension: string, data: string | Buffer) => Promise<boolean>;
  print: (page: Printable) => Promise<boolean>;
  backup: () => Promise<boolean>;
  readKey: (endpoint: string) => string | undefined;
  prepareKey: (endpoint: string, key?: string, clear?: boolean) => () => Promise<void>;
};

export function createRoutes(db: DB, desktop: Desktop, demo: boolean) {
  const write = createWriter(db);
  const auth = authentication(db, write, demo);
  const products = catalog(db, write);
  const orders = transactions(db, write);
  const ops = operations(db, write);
  const insights = analytics(db);
  const ai = assistant(db, write, insights, desktop.readKey);

  function permit<T, I = Record<string, never>>(roles: readonly Role[] | undefined, fn: (user: Awaited<ReturnType<typeof auth.requireUser>>, input: I) => T) {
    return async (input: I) => fn(await auth.requireUser(roles), input);
  }

  async function settings() {
    const record = await db.setting.findUniqueOrThrow({ where: { id: 1 }, select: {
      business: true, address: true, contact: true, currency: true, taxBps: true, prefix: true,
      theme: true, aiEndpoint: true, aiModel: true, demo: true,
    } });
    return { ...record, aiConfigured: Boolean(desktop.readKey(record.aiEndpoint)) };
  }

  const routes = {
    'auth:status': (_input: Parsed<'auth:status'>) => auth.status(),
    'auth:setup': auth.setup,
    'auth:login': auth.login,
    'auth:logout': (_input: Parsed<'auth:logout'>) => { auth.logout(); return true; },
    'auth:password': auth.change,
    'app:reference': permit(undefined, user => ops.reference(user.roleCode)),
    'app:theme': permit(undefined, (_user, input: Parsed<'app:theme'>) => ops.theme(input.theme)),
    'dashboard:read': permit(manager, (_user, input: Parsed<'dashboard:read'>) => insights.dashboard(input)),
    'catalog:products': permit(undefined, user => products.products(user.roleCode === 'CASHIER')),
    'catalog:save': permit(manager, (user, input: Parsed<'catalog:save'>) => products.save(user.id, input)),
    'catalog:archive': permit(manager, (user, input: Parsed<'catalog:archive'>) => products.archive(user.id, input)),
    'catalog:category': permit(manager, (user, input: Parsed<'catalog:category'>) => products.category(user.id, input.name)),
    'catalog:stock': permit(manager, (user, input: Parsed<'catalog:stock'>) => products.stock(user.id, input)),
    'catalog:movements': permit(manager, (_user, input: Parsed<'catalog:movements'>) => products.movements(input.id)),
    'customers:list': permit(manager, () => ops.customers()),
    'customers:save': permit(undefined, (user, input: Parsed<'customers:save'>) => {
      invariant(user.roleCode !== 'CASHIER' || !input.id, 'Cashiers can add customers during checkout.');
      return ops.saveCustomer(user.id, input);
    }),
    'customers:archive': permit(manager, (user, input: Parsed<'customers:archive'>) => ops.archive(user.id, 'Customer', input.id, input.archived)),
    'customers:detail': permit(manager, (_user, input: Parsed<'customers:detail'>) => ops.customer(input.id)),
    'suppliers:list': permit(manager, () => ops.suppliers()),
    'suppliers:save': permit(manager, (user, input: Parsed<'suppliers:save'>) => ops.saveSupplier(user.id, input)),
    'suppliers:archive': permit(manager, (user, input: Parsed<'suppliers:archive'>) => ops.archive(user.id, 'Supplier', input.id, input.archived)),
    'suppliers:detail': permit(manager, (_user, input: Parsed<'suppliers:detail'>) => ops.supplier(input.id)),
    'sales:checkout': permit(cashier, (user, input: Parsed<'sales:checkout'>) => orders.checkout(user.id, input)),
    'sales:list': permit(undefined, (user, input: Parsed<'sales:list'>) => orders.sales(user, input)),
    'sales:detail': permit(undefined, (user, input: Parsed<'sales:detail'>) => orders.detail(user, input.id)),
    'sales:invoice': permit(undefined, async (user, input: Parsed<'sales:invoice'>) => {
      const sale = await orders.detail(user, input.id);
      const page = invoiceDocument(sale);
      return input.print ? desktop.print(page) : desktop.save(sale.invoice, 'pdf', await createPdf(page));
    }),
    'sales:export': permit(undefined, async (user, input: Parsed<'sales:export'>) => {
      const sales = await orders.sales(user, input);
      const rows = sales.map(sale => [
        sale.invoice, day(sale.createdAt), (JSON.parse(sale.customerSnapshot) as { name: string }).name, sale.cashier.name,
        sale.currency, (sale.subtotal / 100).toFixed(2), (sale.discount / 100).toFixed(2), (sale.tax / 100).toFixed(2),
        (sale.total / 100).toFixed(2), paymentName(sale.payment?.method ?? ''), sale.status,
      ]);
      return desktop.save('nexora-sales', 'csv', csv(['Invoice', 'Date', 'Customer', 'Cashier', 'Currency', 'Subtotal', 'Discount', 'Tax', 'Total', 'Method', 'Status'], rows));
    }),
    'sales:cancel': permit(admin, (user, input: Parsed<'sales:cancel'>) => orders.cancel(user.id, input)),
    'purchases:list': permit(manager, () => orders.purchases()),
    'purchases:create': permit(manager, (user, input: Parsed<'purchases:create'>) => orders.purchase(user.id, input)),
    'purchases:receive': permit(manager, (user, input: Parsed<'purchases:receive'>) => orders.receive(user.id, input.id)),
    'expenses:list': permit(manager, (_user, input: Parsed<'expenses:list'>) => ops.expenses(input)),
    'expenses:create': permit(manager, (user, input: Parsed<'expenses:create'>) => ops.expense(user.id, input)),
    'reports:read': permit(manager, (_user, input: Parsed<'reports:read'>) => insights.report(input)),
    'reports:export': permit(manager, async (_user, input: Parsed<'reports:export'>) => {
      const report = await insights.report(input);
      return input.format === 'csv'
        ? desktop.save('nexora-' + report.title.toLowerCase().replace(/ /g, '-'), 'csv', csv(report.headers, report.rows))
        : desktop.print(reportDocument(report, input.from, input.to));
    }),
    'users:list': permit(admin, () => auth.list()),
    'users:save': permit(admin, (user, input: Parsed<'users:save'>) => auth.save(user.id, input)),
    'users:archive': permit(admin, (user, input: Parsed<'users:archive'>) => auth.archive(user.id, input)),
    'settings:read': permit(admin, settings),
    'settings:save': permit(admin, async (user, { aiKey, clearKey, ...input }: Parsed<'settings:save'>) => {
      const aiEndpoint = validateEndpoint(input.aiEndpoint);
      invariant(!aiKey || !clearKey, 'Choose either a new key or removal of the stored key.');
      const replaceKey = desktop.prepareKey(aiEndpoint, aiKey, clearKey);
      await ops.saveSettings(user.id, { ...input, aiEndpoint });
      await replaceKey();
      return settings();
    }),
    'settings:backup': permit(admin, () => desktop.backup()),
    'audit:list': permit(admin, () => ops.audit()),
    'ai:sessions': permit(admin, user => ai.sessions(user.id)),
    'ai:history': permit(admin, (user, input: Parsed<'ai:history'>) => ai.history(user.id, input.id)),
    'ai:ask': permit(admin, (user, input: Parsed<'ai:ask'>) => ai.ask(user.id, input)),
  };
  return routes satisfies Record<Channel, (input: never) => unknown>;
}

function csv(headers: string[], rows: (string | number)[][]) {
  const safeRows = rows.map(row => row.map(value => typeof value === 'string' && /^-?\d+\.\d{2}$/.test(value) ? Number(value) : value));
  return stringify([headers, ...safeRows], { bom: true, escape_formulas: true });
}

export type Routes = ReturnType<typeof createRoutes>;
export type Output<C extends Channel> = Awaited<ReturnType<Routes[C]>>;
