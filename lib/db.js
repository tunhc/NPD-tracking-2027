import pg from 'pg';
import { readFileSync } from 'node:fs';
const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
let ready;

/** Creates the tables the first time an empty database is seen. */
async function open(url) {
  const pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10000 });
  pool.on('error', e => console.error('idle db client', e.message));
  const exists = async c => (await c.query("select to_regclass('public.npd_projects') t")).rows[0].t;
  if (!(await exists(pool))) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('select pg_advisory_xact_lock(270001)'); // two visitors at once
      if (!(await exists(c))) await c.query(schema);
      await c.query('commit');
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  }
  return async (sql, params) => (await pool.query(sql, params)).rows;
}
export function getQuery(url) {
  ready ||= open(url).catch(e => { ready = null; throw e; });
  return ready;
}
