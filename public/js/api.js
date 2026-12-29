// Thin client for the Supabase REST API.
const C = window.NPD_CONFIG || {};
export const configured = !!(C.url && C.key);
const headers = { apikey: C.key, 'Content-Type': 'application/json' };

async function call(path, opt = {}) {
  let r;
  try { r = await fetch(`${C.url}/rest/v1/${path}`, { headers, cache: 'no-store', ...opt }); }
  catch { throw new Error('Mất kết nối, thử lại sau'); }
  const text = await r.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!r.ok) {
    const m = body?.message || `Lỗi ${r.status}`;
    throw new Error(/launch_in_plan/.test(m) ? 'Tháng launch phải từ 03/2027 đến 12/2027 (hoặc chuyển sang On Hold)' : m);
  }
  return body;
}

async function all(path) { // PostgREST returns at most 1000 rows per call
  const out = [];
  for (let off = 0; ; off += 1000) {
    const page = await call(`${path}&limit=1000&offset=${off}`);
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

const COLS = ['id', 'idea_code', 'product_name', 'product_line', 'objective_group', 'activity_type', 'activity_source',
  'sale_target', 'market', 'platform', 'packaging_tier', 'channel', 'sale_priority', 'sales_request_date', 'target_launch',
  'actual_launch', 'sale_pic', 'ref_link', 'proposed_solution', 'pdd_comment', 'sku_qty', 'impl_priority', 'pdd_pic',
  'pdd_start', 'handover_target', 'handover_actual', 'risk_flag', 'ba_report', 'document_link', 'comments', 'mail_title',
  'my_comment', 'my_priority', 'on_hold', 'image_rev', 'updated_at'].join(',');

export const loadDefs = () => call('npd_step_defs?select=key,pos,name&order=pos.asc');
export const loadProjects = () => all(`npd_projects?select=${COLS}&archived=is.false&order=idea_code.asc`);
export const loadSteps = () => all('npd_steps?select=project_id,step_key,status,due,note,updated_at,updated_by&order=project_id.asc,step_key.asc');
export const loadImages = ids => call(`npd_projects?select=id,image,image_rev&id=in.(${ids.join(',')})`);
export const loadLog = id => call(`npd_log?select=id,at,actor,team,changes&project_id=eq.${id}&order=id.desc&limit=100`);
export const latest = async () => (await call('npd_projects?select=id,updated_at&order=updated_at.desc&limit=1'))[0]?.updated_at || '';

const rpc = (fn, body) => call(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(body) });
export const saveProject = (u, id, patch) => rpc('npd_save_project', { p_email: u.email, p_team: u.team, p_id: id, p_patch: patch });
export const saveStep = (u, id, step, patch) => rpc('npd_save_step', { p_email: u.email, p_team: u.team, p_project: id, p_step: step, p_patch: patch });
