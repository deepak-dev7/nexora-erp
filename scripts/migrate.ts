import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDatabase } from '../electron/services/database';

async function migrate() {
  if (existsSync('.env')) process.loadEnvFile();
  const prisma = resolve('prisma');
  const url = process.env.DATABASE_URL ?? 'file:./dev.db';
  if (!url.startsWith('file:') || !url.slice(5) || url.includes('?') || url === 'file::memory:') {
    throw new Error('Set DATABASE_URL to a persistent SQLite path such as file:./dev.db.');
  }
  const file = resolve(prisma, url.slice(5));
  const db = openDatabase(file, join(prisma, 'migrations'));
  try {
    await db.$connect();
    console.log('Database migrations are up to date at ' + file);
  } finally {
    await db.$disconnect();
  }
}

void migrate().catch(error => { console.error(error); process.exitCode = 1; });
