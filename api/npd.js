// Vercel function. The Postgres integration (Vercel > Storage) sets DATABASE_URL.
import { getQuery } from '../lib/db.js';
import { handle } from '../lib/handler.js';

export default async function npd(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.op === 'sync') { // an Office Script calls this from inside Excel, another origin
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    if (req.method === 'OPTIONS') return res.status(204).end();
  }
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) return res.status(503).json({ message: 'Chưa gắn database. Vào Vercel > Storage, tạo Postgres và Connect với project này, rồi Redeploy.' });
  try {
    const [code, out] = await handle(await getQuery(url), req.method, req.query, req.body);
    return res.status(code).json(out);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: 'Không kết nối được database' });
  }
}
