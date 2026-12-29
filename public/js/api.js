// Calls to our own API (api/npd.js).
async function call(params, body) {
  let r;
  try {
    r = await fetch(`/api/npd?${new URLSearchParams(params)}`, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  } catch { throw new Error('Mất kết nối, thử lại sau'); }
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(out?.message || `Lỗi ${r.status}`);
  return out;
}
export const loadData = () => call({ op: 'data' });
export const latest = () => call({ op: 'stamp' });
export const loadImages = ids => call({ op: 'images', ids: ids.join(',') });
export const loadLog = id => call({ op: 'log', id });
export const saveProject = (u, id, patch) => call({ op: 'project' }, { ...u, id, patch });
export const saveStep = (u, id, step, patch) => call({ op: 'step' }, { ...u, id, step, patch });
export const importRows = (u, rows) => call({ op: 'import' }, { ...u, rows });
export const addStep = (u, id, name, after) => call({ op: 'addstep' }, { ...u, id, name, after });
export const dropStep = (u, id, step) => call({ op: 'dropstep' }, { ...u, id, step });
export const syncExcel = (u, sheets, dry) => call({ op: 'sync' }, { ...u, sheets, dry });
export const loadImpact = () => call({ op: 'impact' });
