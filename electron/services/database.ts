import { PrismaClient, Prisma } from '#prisma-client';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { format, parseISO, addDays } from 'date-fns';

export class BusinessError extends Error {}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BusinessError(message);
}

export function openDatabase(file: string, migrations: string) {
  mkdirSync(dirname(file), { recursive: true });
  const sqlite = new DatabaseSync(file);
  try {
    sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    sqlite.exec(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" TEXT PRIMARY KEY NOT NULL, "checksum" TEXT NOT NULL, "finished_at" DATETIME,
      "migration_name" TEXT NOT NULL, "logs" TEXT, "rolled_back_at" DATETIME,
      "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
    );`);
    const done = sqlite.prepare('SELECT checksum, finished_at FROM "_prisma_migrations" WHERE migration_name = ? AND rolled_back_at IS NULL');
    const record = sqlite.prepare('INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at, applied_steps_count) VALUES (?, ?, ?, CURRENT_TIMESTAMP, 1)');
    const folders = readdirSync(migrations, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    const known = sqlite.prepare('SELECT migration_name FROM "_prisma_migrations" WHERE rolled_back_at IS NULL').all();
    invariant(known.every(row => folders.includes(String(row.migration_name))), 'This database requires a newer version of NEXORA ERP.');
    for (const folder of folders) {
      const sql = readFileSync(join(migrations, folder, 'migration.sql'), 'utf8').replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previous = done.get(folder);
      if (previous) {
        invariant(previous.finished_at && previous.checksum === checksum, 'Database migration history does not match this application.');
        continue;
      }
      // SQLite ignores changes to foreign_keys inside a transaction. Check the
      // migrated database explicitly before committing a table-rebuild migration.
      sqlite.exec('PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE;');
      try {
        sqlite.exec(sql.replace(/^PRAGMA (foreign_keys|defer_foreign_keys)\s*=.*;$/gim, ''));
        invariant(sqlite.prepare('PRAGMA foreign_key_check').all().length === 0, 'The migration would break a database relationship.');
        record.run(crypto.randomUUID(), checksum, folder);
        sqlite.exec('COMMIT;');
      } catch (error) {
        sqlite.exec('ROLLBACK;');
        throw error;
      } finally {
        sqlite.exec('PRAGMA foreign_keys = ON;');
      }
    }
  } finally {
    sqlite.close();
  }
  // Prisma's SQLite DSN accepts a native absolute path after the file: prefix.
  return new PrismaClient({ datasourceUrl: 'file:' + file.split(sep).join('/') });
}

export type DB = PrismaClient;
export type Tx = Prisma.TransactionClient;

export function createWriter(db: DB) {
  let pending = Promise.resolve();
  return function write<T>(operation: (transaction: Tx) => Promise<T>): Promise<T> {
    const result = pending.then(() => db.$transaction(operation, { timeout: 25_000 }));
    pending = result.then(() => undefined, () => undefined);
    return result;
  };
}

export async function audit(db: Tx, userId: string, action: string, entity: string, entityId?: string, details = '', createdAt?: Date) {
  await db.auditLog.create({ data: { userId, action, entity, entityId, details, createdAt } });
}

export function dateBounds({ from, to }: { from: string; to: string }) {
  return { gte: parseISO(from), lt: addDays(parseISO(to), 1) };
}

export function day(value: Date) {
  return format(value, 'yyyy-MM-dd');
}
