const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { _electron: electron } = require('playwright-core');

async function run() {
  const dataDir = await mkdtemp(join(tmpdir(), 'nexora-desktop-'));
  const screenshotDir = process.env.NEXORA_SCREENSHOT_DIR;
  const runtime = require('electron');
  let app;
  const rendererErrors = [];

  async function start() {
    app = await electron.launch({ executablePath: runtime, args: ['.', '--demo'], env: { ...process.env, NEXORA_TEST_DATA_PATH: dataDir }, timeout: 30_000 });
    const page = await app.firstWindow({ timeout: 30_000 });
    page.on('pageerror', error => rendererErrors.push(error.message));
    return page;
  }

  async function saveTo(file) {
    await app.evaluate(({ dialog }, destination) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination });
    }, file);
  }

  async function screenshot(page, filename) {
    if (!screenshotDir) return;
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, filename), animations: 'disabled' });
  }

  try {
    let page = await start();
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
    const globals = await page.evaluate(() => ({ require: typeof window.require, process: typeof window.process, bridge: typeof window.nexora?.invoke }));
    assert.deepEqual(globals, { require: 'undefined', process: 'undefined', bridge: 'function' });
    await page.getByLabel('Email address').fill('admin@nexora.example');
    await page.getByLabel('Password', { exact: true }).fill('incorrect-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByText('Invalid email or password.').waitFor();
    await page.getByRole('button', { name: 'Admin', exact: true }).click();
    await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Revenue & expenses' }).waitFor();
    await page.getByRole('button', { name: 'Notifications', exact: true }).click();
    await page.getByText(/remaining · Reorder at/).first().waitFor();
    await page.keyboard.press('Escape');
    await screenshot(page, 'overview.png');
    console.log('PASS Desktop launch, sandboxed preload, invalid password, demo admin, dashboard, notifications');

    await page.getByRole('link', { name: 'Products', exact: true }).click();
    await page.getByRole('button', { name: 'Add product' }).click();
    await page.getByLabel('Product name').fill('QA Test Tea');
    await page.getByLabel('SKU', { exact: true }).fill('QA-TEA');
    await page.getByLabel('Barcode', { exact: true }).fill('9012345678123');
    await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Coffee & Tea' });
    await page.getByLabel('Cost price (INR)').fill('10');
    await page.getByLabel('Selling price (INR)').fill('20');
    await page.getByLabel('Opening stock').fill('12');
    await page.getByRole('button', { name: 'Create product' }).click();
    await page.getByText('Product created.').waitFor();
    await page.getByRole('link', { name: 'Point of Sale', exact: true }).click();
    await page.getByRole('heading', { name: 'Point of Sale' }).waitFor();
    await page.getByLabel('Scan barcode or SKU').fill('9012345678123');
    await page.getByLabel('Scan barcode or SKU').press('Enter');
    await page.getByRole('button', { name: 'Add one QA Test Tea' }).click();
    await page.getByLabel('Discount (INR)').fill('2');
    await page.getByRole('button', { name: 'UPI', exact: true }).click();
    await screenshot(page, 'pos.png');
    await page.getByRole('button', { name: 'Review checkout' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Complete sale' }).click();
    await page.getByRole('button', { name: 'Download PDF' }).waitFor();
    const invoice = join(dataDir, 'invoice.pdf');
    await saveTo(invoice);
    await page.getByRole('button', { name: 'Download PDF' }).click();
    await page.getByText('PDF invoice saved.').waitFor();
    assert.equal((await readFile(invoice)).subarray(0, 5).toString(), '%PDF-');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    console.log('PASS Product creation, barcode checkout, quantity, discount, payment, native PDF save');

    await page.getByRole('link', { name: 'Reports', exact: true }).click();
    await page.getByRole('button', { name: 'Gross Profit', exact: true }).click();
    await page.getByText('Cost of goods sold', { exact: true }).waitFor();
    const csv = join(dataDir, 'report.csv');
    await saveTo(csv);
    await page.getByRole('button', { name: 'Export CSV' }).click();
    await page.getByText('Report CSV saved.').waitFor();
    assert.match(await readFile(csv, 'utf8'), /Gross profit/);
    await page.getByRole('link', { name: 'AI Assistant', exact: true }).click();
    await page.getByRole('button', { name: /Sales today/ }).click();
    await page.getByText('NEXORA Intelligence · Offline analytics', { exact: true }).waitFor();
    await page.getByText(/completed sales generated/).waitFor();
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    const fixtureKey = 'desktop-test-only-provider-key';
    await page.getByLabel('API key', { exact: true }).fill(fixtureKey);
    await page.getByRole('button', { name: 'Save settings' }).click();
    await page.getByText('API key configured', { exact: true }).waitFor();
    const encrypted = await readFile(join(dataDir, 'provider-key.bin'));
    assert.ok(!encrypted.includes(Buffer.from(fixtureKey)));
    await page.getByLabel('Remove saved API key').check();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await page.getByText('Offline analytics', { exact: true }).waitFor();
    await assert.rejects(readFile(join(dataDir, 'provider-key.bin')), { code: 'ENOENT' });
    await page.getByRole('button', { name: 'Data and audit' }).click();
    const backup = join(dataDir, 'backup.db');
    await saveTo(backup);
    await page.getByRole('button', { name: 'Back up database' }).click();
    await page.getByText('Database backup saved.').waitFor();
    const copy = new DatabaseSync(backup);
    assert.equal(copy.prepare('SELECT stock FROM Product WHERE sku = ?').get('QA-TEA').stock, 10);
    copy.close();
    console.log('PASS Financial report and CSV export, real-data offline assistant, OS-backed AI key storage, SQLite backup');

    await app.close();
    app = undefined;
    page = await start();
    await page.getByRole('button', { name: 'Cashier', exact: true }).click();
    await page.getByRole('heading', { name: 'Point of Sale' }).waitFor();
    await page.getByLabel('Search POS catalog').fill('QA-TEA');
    await page.getByRole('button', { name: /QA Test Tea/ }).getByText('10 in stock').waitFor();
    const denied = await page.evaluate(() => window.nexora.invoke('settings:read', {}));
    assert.deepEqual(denied, { ok: false, error: 'You do not have permission for this action.' });
    assert.equal(await page.getByRole('link', { name: 'Settings', exact: true }).count(), 0);
    assert.deepEqual(rendererErrors, []);
    console.log('PASS Electron restart preserves stock and IPC denies cashier administration');
  } finally {
    if (app) await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
