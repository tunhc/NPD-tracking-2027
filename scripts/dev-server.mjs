// Local preview: npm run dev   (NPD_SEED=path/to/file.json loads data; default is an empty board)
// Same API code as production on an in-memory database, or on DATABASE_URL when it is set.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../lib/handler.js';

const root = fileURLToPath(new URL('../public', import.meta.url));
const port = +process.env.PORT || 3000;
let query;
if (process.env.DATABASE_URL) query = await (await import('../lib/db.js')).getQuery(process.env.DATABASE_URL);
else {
  const db = await (await import('./local-db.mjs')).createDb(process.env.NPD_SEED);
  query = async (sql, params) => (await db.query(sql, params)).rows;
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/npd') {
      let body = '';
      for await (const c of req) body += c;
      const [code, out] = await handle(query, req.method, Object.fromEntries(url.searchParams), body ? JSON.parse(body) : null);
      res.writeHead(code, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    const f = path.join(root, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!f.startsWith(root + path.sep)) throw new Error('path');
    const b = await readFile(f);
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(b);
  } catch (e) { res.writeHead(404); res.end(e.message); }
}).listen(port, () => console.log(`http://localhost:${port}`));
