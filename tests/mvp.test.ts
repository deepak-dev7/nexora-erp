import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { createRoutes, type Desktop } from '../electron/ipc/routes';
import { day, openDatabase } from '../electron/services/database';
import { demoPassword, seedDemo } from '../prisma/seed';
import { schemas } from '../shared/contracts';

const migrations = resolve('prisma/migrations');

test('local ERP acceptance workflows against migrated SQLite', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'nexora-erp-'));
  const file = join(directory, 'business & stock.db');
  let db = openDatabase(file, migrations);
  let key: { endpoint: string; value: string } | undefined;
  const exports: { name: string; extension: string; data: string | Buffer }[] = [];
  const printed: string[] = [];
  const desktop: Desktop = {
    save: async (name, extension, data) => { exports.push({ name, extension, data }); return true; },
    print: async page => { printed.push(page.title); return true; },
    backup: async () => true,
    readKey: endpoint => key?.endpoint === endpoint ? key.value : undefined,
    prepareKey: (endpoint, value, clear) => async () => { if (clear) key = undefined; else if (value) key = { endpoint, value }; },
  };
  let routes = createRoutes(db, desktop, false);
  const admin = { name: 'Test Administrator', email: 'admin@test.example', password: 'Example-only-admin-472!' };
  const cashier = { name: 'Test Cashier', email: 'cashier@test.example', password: 'Temporary-cashier-472!' };
  const today = day(new Date());
  const range = { from: today, to: today };
  let categoryId: string;
  let firstId: string;
  let secondId: string;
  let saleId: string;
  let supplierId: string;

  t.after(async () => {
    await db.$disconnect();
    await rm(directory, { recursive: true, force: true });
  });

  await t.test('first-run setup, bcrypt, incorrect password rejection and authorization', async () => {
    assert.equal((await routes['auth:status']({})).needsSetup, true);
    assert.equal((await routes['auth:setup'](admin)).user?.roleCode, 'ADMIN');
    const stored = await db.user.findUniqueOrThrow({ where: { email: admin.email } });
    assert.match(stored.passwordHash, /^\$2[aby]\$/);
    assert.notEqual(stored.passwordHash, admin.password);
    await assert.rejects(routes['auth:setup'](admin), /already exists/);
    await routes['users:save']({ ...cashier, roleCode: 'CASHIER' });
    routes['auth:logout']({});
    await assert.rejects(routes['catalog:products']({}), /Sign in/);
    await assert.rejects(routes['auth:login']({ email: admin.email, password: 'incorrect' }), /Invalid email or password/);
    assert.equal((await routes['auth:login'](cashier)).user?.mustChange, true);
    await assert.rejects(routes['catalog:products']({}), /temporary password/);
    cashier.password = 'Changed-cashier-472!';
    assert.equal((await routes['auth:password']({ current: 'Temporary-cashier-472!', password: cashier.password })).user?.mustChange, false);
    await assert.rejects(routes['settings:read']({}), /permission/);
    await assert.rejects(routes['purchases:list']({}), /permission/);
    await assert.rejects(routes['ai:ask']({ question: 'What were sales today?' }), /permission/);
    await routes['auth:login'](admin);
  });

  await t.test('create, edit and reopen database with stored inventory', async () => {
    await routes['settings:save']({ business: 'Test Outlet', address: '42 Market Street', contact: '', currency: 'INR', taxBps: 500, prefix: 'NX', theme: 'light', aiEndpoint: 'https://api.openai.com/v1', aiModel: 'test-model' });
    categoryId = (await routes['catalog:category']({ name: 'Test catalog' })).id;
    supplierId = (await routes['suppliers:save']({ name: 'Test Supplier', contact: 'Test contact', email: '', address: '', phone: '' })).id;
    const template = { name: 'Tea', sku: 'TEA-001', barcode: '8901000000123', categoryId, supplierId, cost: 600, price: 1200, opening: 10, reorderLevel: 3 };
    firstId = (await routes['catalog:save'](template)).id;
    secondId = (await routes['catalog:save']({ ...template, name: 'Coffee', sku: 'COF-001', barcode: '', opening: 1 })).id;
    await routes['catalog:save']({ ...template, id: firstId, name: 'Breakfast Tea', opening: 500 });
    assert.equal((await routes['catalog:movements']({ id: firstId })).length, 1);
    await db.$disconnect();
    db = openDatabase(file, migrations);
    routes = createRoutes(db, desktop, false);
    await routes['auth:login'](admin);
    const product = (await routes['catalog:products']({})).find(row => row.id === firstId);
    assert.equal(product?.name, 'Breakfast Tea');
    assert.equal(product?.stock, 10);
  });

  await t.test('checkout, retry, sufficient stock validation and transaction consistency', async () => {
    assert.equal(schemas['sales:checkout'].safeParse({ received: false, lines: [] }).success, false);
    await routes['auth:login'](cashier);
    assert.equal((await routes['catalog:products']({}))[0].cost, null);
    const customer = await routes['customers:save']({ name: 'Buyer', phone: '0000000000', email: 'private-buyer@test.example', address: 'Private Address' });
    await assert.rejects(routes['customers:save']({ id: customer.id, name: 'Altered', email: '', phone: '', address: '' }), /Cashiers can add/);
    const rejected = { requestId: crypto.randomUUID(), customerId: null, lines: [{ productId: firstId, quantity: 1 }, { productId: secondId, quantity: 2 }], discount: 0, method: 'CASH' as const, expectedTotal: 3780, received: true as const };
    await assert.rejects(routes['sales:checkout'](rejected), /Insufficient stock/);
    assert.equal(await db.sale.count(), 0);
    assert.equal(await db.payment.count(), 0);
    assert.equal(await db.stockMovement.count({ where: { kind: 'SALE' } }), 0);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: firstId } })).stock, 10);
    const request = { ...rejected, requestId: crypto.randomUUID(), customerId: customer.id, lines: [{ productId: firstId, quantity: 2 }], discount: 400, method: 'UPI' as const, expectedTotal: 2100 };
    const [sale, retried] = await Promise.all([routes['sales:checkout'](request), routes['sales:checkout'](request)]);
    saleId = sale.id;
    assert.equal(sale.id, retried.id);
    assert.equal(sale.tax, 100);
    assert.equal(sale.invoice, 'NX-000001');
    assert.equal(sale.payment?.amount, 2100);
    assert.equal(await db.sale.count(), 1);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: firstId } })).stock, 8);
    assert.equal((await routes['sales:list']({ ...range, search: 'buyer' })).length, 1);
    assert.equal(await routes['sales:invoice']({ id: sale.id, print: false }), true);
    assert.ok(Buffer.isBuffer(exports.at(-1)?.data));
    assert.equal((exports.at(-1)!.data as Buffer).subarray(0, 5).toString(), '%PDF-');
    await routes['auth:login'](admin);
  });

  await t.test('purchase receipt guard, recorded stock costs, expenses and reports', async () => {
    const order = await routes['purchases:create']({ supplierId, lines: [{ productId: firstId, quantity: 3, unitCost: 800 }] });
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: firstId } })).stock, 8);
    const receipts = await Promise.allSettled([routes['purchases:receive']({ id: order.id }), routes['purchases:receive']({ id: order.id })]);
    assert.equal(receipts.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: firstId } })).stock, 11);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: firstId } })).cost, 800);
    await routes['expenses:create']({ title: 'Test expense', category: 'Rent', amount: 350, date: today, description: '', method: 'CARD' });
    const dashboard = await routes['dashboard:read'](range);
    assert.deepEqual(dashboard.metrics, { revenue: 2000, cost: 1200, gross: 800, net: 450, tax: 100, collected: 2100, discount: 400, expenses: 350, orders: 1 });
    assert.equal(dashboard.categories[0].value, 2000);
    const report = await routes['reports:read']({ ...range, type: 'Net Operating Profit' });
    assert.deepEqual(report.rows.at(-1), ['Net operating profit', '4.50']);
    assert.equal(await routes['reports:export']({ ...range, type: 'Daily Sales', format: 'csv' }), true);
    assert.match(String(exports.at(-1)?.data), /Net sales \(INR\),Tax \(INR\),Payments \(INR\)/);
    assert.equal(await routes['reports:export']({ ...range, type: 'Net Operating Profit', format: 'print' }), true);
    assert.equal(printed.at(-1), 'Net Operating Profit');
  });

  await t.test('offline fallback, scoped SDK context, and conversation access', async () => {
    const offline = await routes['ai:ask']({ question: 'How much were sales today?' });
    assert.equal(offline.messages[1].source, 'offline');
    assert.match(offline.messages[1].body, /20\.00 in net sales/);
    let received: { path?: string; body?: string; auth?: string };
    const local = createServer((request, response) => {
      let body = '';
      request.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('end', () => {
        received = { path: request.url, body, auth: request.headers.authorization };
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Verified test response.' } }] }));
      });
    });
    await new Promise<void>((resolve, reject) => { local.once('error', reject); local.listen(0, '127.0.0.1', resolve); });
    try {
      const address = local.address();
      assert.ok(address && typeof address !== 'string');
      const settings = await routes['settings:read']({});
      await routes['settings:save'](schemas['settings:save'].parse({ ...settings, aiEndpoint: 'http://127.0.0.1:' + address.port + '/v1', aiKey: 'test-only-provider-key' }));
      const online = await routes['ai:ask']({ id: offline.id, question: 'What is gross profit today?' });
      assert.equal(online.messages.at(-1)?.source, 'online');
      assert.equal(online.messages.at(-1)?.body, 'Verified test response.');
      assert.equal(received!.path, '/v1/chat/completions');
      assert.equal(received!.auth, 'Bearer test-only-provider-key');
      assert.match(received!.body!, /grossProfit/);
      assert.doesNotMatch(received!.body!, /private-buyer|Private Address|test-only-provider-key|passwordHash/);
      await routes['users:save']({ name: 'Other Admin', email: 'other@test.example', password: 'Other-temporary-472!', roleCode: 'ADMIN' });
      await routes['auth:login']({ email: 'other@test.example', password: 'Other-temporary-472!' });
      await routes['auth:password']({ current: 'Other-temporary-472!', password: 'Other-changed-472!' });
      await assert.rejects(routes['ai:history']({ id: offline.id }), /unavailable/);
    } finally {
      await new Promise<void>(resolve => local.close(() => resolve()));
    }
    await routes['auth:login'](admin);
  });

  await t.test('cancellation preserves invoice and reverses inventory and payment exactly once', async () => {
    await routes['sales:cancel']({ id: saleId, reason: 'Test cancellation' });
    await assert.rejects(routes['sales:cancel']({ id: saleId, reason: 'Retry' }), /already been cancelled/);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: firstId } })).stock, 13);
    assert.equal((await routes['sales:detail']({ id: saleId })).status, 'CANCELLED');
    assert.ok((await routes['sales:detail']({ id: saleId })).payment?.reversedAt);
    assert.equal((await routes['dashboard:read'](range)).metrics.revenue, 0);
  });
});

test('demo seed uses an isolated database with reconciled balances and three roles', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nexora-demo-'));
  const db = openDatabase(join(directory, 'demo.db'), migrations);
  try {
    await seedDemo(db);
    await seedDemo(db);
    assert.deepEqual(await Promise.all([db.product.count(), db.category.count(), db.customer.count(), db.supplier.count(), db.sale.count(), db.purchase.count(), db.expense.count()]), [30, 6, 20, 5, 100, 5, 14]);
    const ledger = await db.stockMovement.groupBy({ by: ['productId'], _sum: { delta: true } });
    const productStock = await db.product.findMany({ select: { id: true, stock: true } });
    assert.ok(productStock.every(product => product.stock === ledger.find(row => row.productId === product.id)?._sum.delta));
    const desktop: Desktop = {
      readKey: () => undefined, save: async () => false, print: async () => false,
      backup: async () => false, prepareKey: () => async () => {},
    };
    const demoRoutes = createRoutes(db, desktop, true);
    for (const [email, role] of [['admin', 'ADMIN'], ['manager', 'MANAGER'], ['cashier', 'CASHIER']]) {
      const status = await demoRoutes['auth:login']({ email: email + '@nexora.example', password: demoPassword });
      assert.equal(status.user?.roleCode, role);
      assert.equal(status.user?.mustChange, false);
    }
    const productionRoutes = createRoutes(db, desktop, false);
    await assert.rejects(productionRoutes['auth:login']({ email: 'admin@nexora.example', password: demoPassword }), /Invalid email or password/);
  } finally {
    await db.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
