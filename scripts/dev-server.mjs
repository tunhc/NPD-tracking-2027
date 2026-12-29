// Local preview: npm run dev   (NPD_SEED=path/to/file.json loads data; default is an empty board)
// Serves public/ and imitates the few Supabase REST calls the page makes. Data is in memory only.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './local-db.mjs';

const root = fileURLToPath(new URL('../public', import.meta.url));
const port = +process.env.PORT || 3000;
const db = await createDb(process.env.NPD_SEED);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const json = (res, code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
const ident = s => { if (!/^[a-z_]+$/.test(s)) throw new Error('bad identifier ' + s); return s; };

async function rest(req, res, url) {
  const name = url.pathname.slice('/rest/v1/'.length);
  if (name.startsWith('rpc/')) {
    let body = '';
    for await (const c of req) body += c;
    const a = Object.entries(JSON.parse(body));
    const sql = `select ${ident(name.slice(4))}(${a.map(([k], i) => `${ident(k)} => $${i + 1}`)}) as r`;
    const r = await db.query(sql, a.map(([k, v]) => (k === 'p_patch' ? JSON.stringify(v) : v)));
    return json(res, 200, r.rows[0].r === '' ? null : r.rows[0].r);
  }
  const q = url.searchParams, where = [], args = [];
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    if (v.startsWith('eq.')) { args.push(v.slice(3)); where.push(`${ident(k)}::text = $${args.length}`); }
    else if (v.startsWith('is.')) where.push(`${ident(k)} is ${ident(v.slice(3))}`);
    else if (v.startsWith('in.(')) { args.push(v.slice(4, -1).split(',')); where.push(`${ident(k)}::text = any($${args.length})`); }
  }
  const order = q.get('order')?.split(',').map(o => o.split('.').map(ident).join(' '));
  const r = await db.query(`select to_jsonb(t) j from (select ${q.get('select').split(',').map(ident)} from ${ident(name)}
    ${where.length ? 'where ' + where.join(' and ') : ''} ${order ? 'order by ' + order : ''}
    limit ${Math.min(+q.get('limit') || 1000, 1000)} offset ${+q.get('offset') || 0}) t`, args);
  json(res, 200, r.rows.map(x => x.j));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url);
    if (url.pathname === '/config.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end("window.NPD_CONFIG={url:location.origin,key:'local'}");
    }
    const f = path.join(root, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!f.startsWith(root + path.sep)) throw new Error('path');
    const b = await readFile(f);
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(b);
  } catch (e) { json(res, e.code === 'ENOENT' ? 404 : 400, { message: e.message }); }
}).listen(port, () => console.log(`http://localhost:${port}`));
