// The real migration on an in-memory Postgres, called as the "anon" role like the live site.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');

export async function createDb(seedPath) {
  const db = new PGlite();
  await db.exec('create role anon nologin; create role authenticated nologin;');
  await db.exec(read('../supabase/migrations/0001_npd_schema.sql'));
  if (seedPath) {
    await db.exec(read('./import-fn.sql'));
    await db.query('select npd_import($1::jsonb)', [readFileSync(seedPath, 'utf8')]);
  }
  await db.exec('set role anon');
  return db;
}
