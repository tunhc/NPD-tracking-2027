// The real schema on an in-memory Postgres.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
export async function createDb(seedPath) {
  const db = new PGlite();
  await db.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  if (seedPath) await db.query('select npd_import($1::jsonb)', [readFileSync(seedPath, 'utf8')]);
  return db;
}
