// The whole API, independent of where Postgres runs. `query(sql, params)` resolves to rows.
const one = async (query, sql, params) => (await query(sql, params))[0]?.j ?? null;
const STAMP = "(select max(updated_at)::text from npd_projects)";

const GET = {
  stamp: q => one(q, `select to_jsonb(${STAMP}) j`),
  data: q => one(q, `select jsonb_build_object(
      'stamp', ${STAMP},
      'defs', (select jsonb_agg(d order by pos) from npd_step_defs d),
      'projects', (select coalesce(jsonb_agg(to_jsonb(p) - 'image' order by idea_code), '[]') from npd_projects p where not archived),
      'steps', (select coalesce(jsonb_agg(s), '[]') from npd_steps s join npd_projects p on p.id = s.project_id where not p.archived)) j`),
  images: (q, p) => one(q, `select coalesce(jsonb_agg(jsonb_build_object('id', id, 'image', image, 'image_rev', image_rev)), '[]') j
      from npd_projects where id = any($1::bigint[])`, [String(p.ids || '').split(',').filter(x => /^\d{1,15}$/.test(x)).slice(0, 50)]),
  log: (q, p) => one(q, `select coalesce(jsonb_agg(l), '[]') j from (select id, at, actor, team, changes from npd_log
      where project_id = $1::bigint order by id desc limit 100) l`, [/^\d{1,15}$/.test(p.id) ? p.id : 0]),
};
const POST = {
  project: (q, b) => one(q, 'select to_jsonb(npd_save_project($1::text, $2::text, $3::bigint, $4::jsonb)) j',
    [b.email, b.team, b.id ?? null, JSON.stringify(b.patch ?? {})]),
  step: (q, b) => q('select npd_save_step($1::text, $2::text, $3::bigint, $4::text, $5::jsonb)',
    [b.email, b.team, b.id, b.step, JSON.stringify(b.patch ?? {})]).then(() => true),
  import: async (q, b) => {
    await q('select npd_check_actor($1::text, $2::text)', [b.email, b.team]);
    return one(q, 'select to_jsonb(npd_import($1::jsonb)) j', [JSON.stringify(b.rows ?? [])]);
  },
};

export async function handle(query, method, params, body) {
  const table = method === 'GET' ? GET : method === 'POST' ? POST : {};
  const op = Object.hasOwn(table, params.op ?? '') ? table[params.op] : null;
  if (!op) return [404, { message: 'Không có chức năng này' }];
  try { return [200, await op(query, method === 'GET' ? params : body ?? {})]; } catch (e) {
    if (e.constraint === 'launch_in_plan' || /launch_in_plan/.test(e.message)) return [400, { message: 'Tháng launch phải từ 03/2027 đến 12/2027 (hoặc chuyển sang On Hold)' }];
    if (['22023', 'P0002', 'P0001'].includes(e.code)) return [400, { message: e.message }]; // raised by our own functions
    if (/^2[23]/.test(e.code || '')) return [400, { message: 'Giá trị không hợp lệ' }];
    console.error(e);
    return [500, { message: 'Lỗi database, thử lại sau' }];
  }
}
