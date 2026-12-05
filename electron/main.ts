import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, session } from 'electron';
import { readFileSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Prisma } from '#prisma-client';
import { schemas, type Channel } from '../shared/contracts';
import { createRoutes, type Desktop } from './ipc/routes';
import { BusinessError, day, invariant, openDatabase, type DB } from './services/database';
import { printableHtml } from './services/documents';
import { seedDemo } from '../prisma/seed';

const demo = !app.isPackaged && process.argv.includes('--demo');
const testData = !app.isPackaged ? process.env.NEXORA_TEST_DATA_PATH : undefined;
if (testData) app.setPath('userData', resolve(testData));
else if (demo) app.setPath('userData', join(app.getPath('appData'), 'NEXORA ERP Demo'));
else app.setPath('userData', join(app.getPath('appData'), 'NEXORA ERP'));

const dataPath = app.getPath('userData');
const dbPath = join(dataPath, 'nexora.db');
const secretFile = join(dataPath, 'provider-key.bin');
const rendererPath = join(app.getAppPath(), 'dist');
const pageUrl = 'nexora://desktop/index.html';
let db: DB | undefined;
let window: BrowserWindow | undefined;
let closing = false;

protocol.registerSchemesAsPrivileged([{ scheme: 'nexora', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function protectedStorage() {
  return safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
}

function desktopActions(): Desktop {
  async function destination(name: string, extension: string) {
    invariant(window, 'The application window is unavailable.');
    const result = await dialog.showSaveDialog(window, { defaultPath: name + '.' + extension, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
    return result.canceled ? undefined : result.filePath;
  }

  return {
    async save(name, extension, data) {
      const file = await destination(name, extension);
      if (!file) return false;
      await writeFile(file, data);
      return true;
    },
    async print(page) {
      const printView = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      try {
        await printView.loadURL('data:text/html;charset=UTF-8,' + encodeURIComponent(printableHtml(page)));
        return await new Promise<boolean>((resolve, reject) => {
          printView.webContents.print({ printBackground: true }, (success, reason) => {
            if (!success && reason && !/cancel/i.test(reason)) reject(new BusinessError('Printing failed. Check that a printer is available.'));
            else resolve(success);
          });
        });
      } finally {
        printView.destroy();
      }
    },
    async backup() {
      const file = await destination('nexora-backup-' + day(new Date()), 'db');
      if (!file) return false;
      invariant(resolve(file).toLowerCase() !== resolve(dbPath).toLowerCase(), 'Choose a different file from the live database.');
      const temporary = file + '.' + crypto.randomUUID() + '.tmp';
      const sqlite = new DatabaseSync(dbPath);
      try {
        sqlite.exec('PRAGMA busy_timeout = 5000;');
        sqlite.prepare('VACUUM INTO ?').run(temporary);
        await rename(temporary, file);
        return true;
      } finally {
        sqlite.close();
        await rm(temporary, { force: true });
      }
    },
    readKey(endpoint) {
      if (!protectedStorage()) return undefined;
      try {
        const saved = JSON.parse(safeStorage.decryptString(readFileSync(secretFile))) as { endpoint: string; key: string };
        return saved.endpoint === endpoint ? saved.key : undefined;
      } catch {
        return undefined;
      }
    },
    prepareKey(endpoint, key, clear) {
      if (clear) return () => rm(secretFile, { force: true });
      if (!key) return async () => {};
      invariant(protectedStorage(), 'No operating-system secret store is available. Offline analytics is available.');
      const encrypted = safeStorage.encryptString(JSON.stringify({ endpoint, key }));
      return async () => {
        const temporary = secretFile + '.' + crypto.randomUUID() + '.tmp';
        try {
          await writeFile(temporary, encrypted, { flag: 'wx', mode: 0o600 });
          await rename(temporary, secretFile);
        } finally {
          await rm(temporary, { force: true });
        }
      };
    },
  };
}

function makeWindow() {
  window = new BrowserWindow({
    title: 'NEXORA ERP', width: 1440, height: 950, minWidth: 850, minHeight: 630,
    backgroundColor: '#F6F8FC', autoHideMenuBar: true, icon: join(app.getAppPath(), 'assets', 'icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  window.on('closed', () => { window = undefined; });
  void window.loadURL(pageUrl);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(async () => {
    protocol.handle('nexora', request => {
      const url = new URL(request.url);
      if (url.hostname !== 'desktop' || request.method !== 'GET') return new Response(null, { status: 403 });
      try {
        const file = resolve(rendererPath, '.' + decodeURIComponent(url.pathname));
        const path = relative(rendererPath, file);
        if (!path || path.startsWith('..') || isAbsolute(path)) return new Response(null, { status: 404 });
        return net.fetch(pathToFileURL(file).href).catch(() => new Response(null, { status: 404 }));
      } catch {
        return new Response(null, { status: 404 });
      }
    });
    db = openDatabase(dbPath, join(app.getAppPath(), 'prisma', 'migrations'));
    if (demo) await seedDemo(db);
    const routes = createRoutes(db, desktopActions(), demo);
    for (const channel of Object.keys(schemas) as Channel[]) {
      ipcMain.handle(channel, async (event, raw: unknown) => {
        try {
          invariant(window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame &&
            event.senderFrame.url.split('#')[0] === pageUrl, 'This request did not originate in the application.');
          const parsed = schemas[channel].safeParse(raw);
          invariant(parsed.success, parsed.error?.issues[0]?.message ?? 'Invalid request.');
          // Both the schema and route are selected by this registered channel.
          const route: (input: never) => unknown = routes[channel];
          const data = await route(parsed.data as never);
          return { ok: true, data };
        } catch (error) {
          if (error instanceof BusinessError) return { ok: false, error: error.message };
          if (error instanceof Prisma.PrismaClientKnownRequestError) {
            if (error.code === 'P2002') return { ok: false, error: 'A record with that identifier already exists.' };
            if (error.code === 'P2003' || error.code === 'P2025') return { ok: false, error: 'A referenced record is no longer available.' };
          }
          console.error('IPC action failed:', channel, error instanceof Error ? error.name : 'UnknownError');
          return { ok: false, error: 'The operation could not be completed. Try again.' };
        }
      });
    }
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    makeWindow();
    app.on('activate', () => { if (!window) makeWindow(); });
  }).catch(error => {
    console.error(error);
    dialog.showErrorBox('NEXORA ERP could not start', error instanceof BusinessError ? error.message : 'The application could not open its local data. Check the startup log for details.');
    app.quit();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', event => {
    if (!db || closing) return;
    closing = true;
    event.preventDefault();
    void db.$disconnect().finally(() => app.quit());
  });
}
