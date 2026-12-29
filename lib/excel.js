// Reads the raw cells of the master file and applies what changed in Excel since the last sync.
// Columns are found by their header, so they can be moved; a renamed header stops being read.
import { MONTHS, monthOf } from '../public/js/logic.js';

export const SHEETS = ['NPD Plan 2027', 'NPD Plan 2026', 'Meeting Notes', 'Step-In-Progess'];
const clean = v => String(v ?? '').normalize('NFC').replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();
const norm = v => clean(v).toLowerCase();

// field -> [type, ...headers]
const FIELDS = {
  product_name: ['line', 'product name'], product_line: ['line', 'product line'], activity_source: ['line', 'activity type'],
  sale_target: ['text', 'sale target'], market: ['line', 'market'], platform: ['line', 'platform'],
  packaging_tier: ['line', 'packaing tier', 'packaging tier'], channel: ['line', 'channel'], sale_priority: ['int', 'sale priority'],
  sales_request_date: ['date', 'sales request date'], target_launch: ['date', 'target launch date'],
  actual_launch: ['date', 'actual launch date', 'actual launching date'], sale_pic: ['line', 'sale pic'], ref_link: ['link', 'ref link'],
  proposed_solution: ['text', 'proposed solution'], pdd_comment: ['text', 'pd&d comment'], objective_group: ['upper', 'objective group'],
  sku_qty: ['int', 'sku qty'], impl_priority: ['int', 'implementation priority'], pdd_pic: ['line', 'pd&d pic'],
  pdd_start: ['date', 'pd&d start date'], handover_target: ['date', 'pd&d target handover date'], handover_actual: ['date', 'pd&d actual handover date'],
  ba_report: ['link', 'ba report'], document_link: ['link', 'document link'], comments: ['text', 'comments / feedback'],
  my_comment: ['text', "anh mỹ's comment", "anh my's comment"], my_priority: ['line', "anh mỹ's priority"], mail_title: ['line', 'mail title', 'title mail'],
};
const STEP_HEAD = {
  'market research (ba report)': 'market_research', 'patent check': 'patent_check', 'product design': 'product_design', 'request for quotation (rfq)': 'rfq',
  quotation: 'quotation', "y4a's internal meeting": 'internal_meeting', 'financial analysis': 'financial_analysis', 'bod approval': 'bod_approval',
  '3d printed prototype': 'prototype_3d', mold: 'mold', sample: 'sample', 'sample review': 'sample_review', 'performance test': 'performance_test',
  'vendor implementation confirmation': 'vendor_confirmation', 'pd handover': 'pd_handover', 'chemical test': 'chemical_test', 'sioc test': 'sioc_test',
  'technical doc': 'technical_doc', 'initial order plan': 'initial_order_plan', 'po issued': 'po_issued', 'first mass production': 'first_mass_production',
  shipment: 'shipment', commercialized: 'commercialized',
};
const ORDER = Object.values(STEP_HEAD);
const CURRENT = { ...STEP_HEAD, 'market research': 'market_research', rfq: 'rfq', 'y4a internal meeting': 'internal_meeting', 'yes4all internal meeting': 'internal_meeting' };
const STATUS = { done: 'Done', 'n/a': 'Cancel', cancel: 'Cancel', cancelled: 'Cancel', canceled: 'Cancel', 'in progress': 'In progress', mold: 'In progress', hold: 'Hold' };

/**
 * People type dd/mm/yyyy into a mm/dd/yyyy workbook: Excel keeps 28/03 as text but turns 05/01 into
 * 1 May -> May 1st, i.e. day and month swapped. Any real date with a day up to 12 is therefore swapped back.
 */
export function toDate(v) {
  const iso = (y, m, d) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return y >= 2000 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}` : null;
  };
  if (typeof v === 'number') {
    const t = new Date(Math.round((Math.floor(v) - 25569) * 864e5));
    if (isNaN(t)) return null;
    const [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
    return d <= 12 ? iso(y, d, m) : iso(y, m, d);
  }
  const n = (String(v ?? '').match(/\d+/g) || []).map(Number).filter(Boolean);
  return n.length === 3 ? iso(n[2], n[1], n[0]) : null;
}
function read(type, v, link) {
  if (type === 'date') return toDate(v);
  if (type === 'link') return /^https?:\/\//i.test(link || '') ? link : null;
  if (type === 'int') return typeof v === 'number' || /^\s*\d+\s*$/.test(v ?? '') ? Math.trunc(+v) : null;
  if (/^#[A-Z/0]+[!?]?$/.test(v)) return null; // #VALUE!
  const s = type === 'text' ? String(v ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim() : clean(v);
  return (type === 'upper' ? s.toUpperCase() : s).slice(0, 4000) || null;
}

/** Finds the header row; `at(row, header…)` then reads a cell by header text. */
function table(sheet, need) {
  const h = sheet?.values?.findIndex(r => need.every(n => r.some(c => norm(c) === n))) ?? -1;
  if (h < 0) return null;
  const col = {};
  for (const src of [sheet.values[h - 1] || [], sheet.values[h]]) src.forEach((c, i) => { if (norm(c)) col[norm(c)] = i; });
  return {
    rows: sheet.values.slice(h + 1).map((r, i) => ({ r, n: h + 1 + i })),
    has: names => names.some(n => n in col),
    at: ({ r, n }, names) => { const i = col[names.find(x => x in col)]; return i == null ? [null, null] : [r[i], sheet.links?.[`${n}:${i}`]]; },
  };
}

/** Cells -> [{src, idea_code, fields, steps, current}] */
export function readWorkbook(sheets) {
  const get = n => sheets.find(s => norm(s.name) === norm(n));
  const out = [], warnings = [];
  for (const [src, name] of [['27', SHEETS[0]], ['26', SHEETS[1]]]) {
    const t = table(get(name), ['product name', 'idea code']);
    if (!t) { warnings.push(`Không đọc được tab "${name}"`); continue; }
    const fields = Object.entries(FIELDS).filter(([, [, ...h]]) => t.has(h));
    const lost = Object.entries(FIELDS).filter(([k, [, ...h]]) => !t.has(h) && k !== 'packaging_tier').map(([, d]) => d[1]);
    if (lost.length) warnings.push(`Tab "${name}" thiếu cột: ${lost.join(', ')}`);
    for (const row of t.rows) {
      const f = Object.fromEntries(fields.map(([k, [type, ...h]]) => [k, read(type, ...t.at(row, h))]));
      if (!f.product_name) continue;
      f.product_name = f.product_name.slice(0, 200);
      for (const k of ['my_comment', 'my_priority']) if (f[k] === 'link') f[k] = null;
      if (norm(f.activity_source) === 'new variation') f.activity_type = 'New Design - New variation';
      const code = read('int', t.at(row, ['idea code'])[0]);
      f.on_hold = norm(t.at(row, ['project status'])[0]) === 'on hold';
      f.risk_flag = ['at risk', 'delayed'].includes(norm(t.at(row, ['schedule status', 'progress status'])[0])) && !f.handover_actual;
      // Two rows can share a name and have no idea code: tell them apart by order
      const nth = out.filter(x => x.src === src && norm(x.fields.product_name) === norm(f.product_name)).length;
      out.push({ src, nth, idea_code: code, fields: f, steps: {}, current: CURRENT[norm(t.at(row, ['current step'])[0])] || null });
    }
  }
  const mt = table(get(SHEETS[2]), ['product name', 'priority']);
  if (mt) {
    for (const row of mt.rows) {
      const code = read('int', mt.at(row, ['idea code'])[0]), name = norm(mt.at(row, ['product name'])[0]);
      const p = name && (out.find(x => code && x.idea_code === code) || out.find(x => x.src === '27' && norm(x.fields.product_name) === name));
      if (p) Object.assign(p.fields, { market_size: read('line', mt.at(row, ['market size us ytd 2026', 'market size'])[0]), priority_seq: read('line', mt.at(row, ['priority'])[0]) });
    }
  } else warnings.push(`Không đọc được tab "${SHEETS[2]}"`);
  const st = table(get(SHEETS[3]), ['product name', 'po issued']);
  if (!st) warnings.push(`Không đọc được tab "${SHEETS[3]}"`);
  const stepRows = (st?.rows || []).map(row => ({
    code: read('int', st.at(row, ['idea code'])[0]), name: norm(st.at(row, ['product name'])[0]),
    steps: Object.fromEntries(Object.entries(STEP_HEAD).map(([h, k]) => [k, STATUS[norm(st.at(row, [h])[0])]]).filter(x => x[1])),
  })).filter(x => x.name);
  return { cards: out, stepRows, warnings };
}

const same = (a, b) => (a ?? null) === (b ?? null);

/** b.sheets = [{name, values, links}]; b.dry = only report what would change. */
export async function sync(q, b) {
  if (!Array.isArray(b.sheets) || !b.sheets.every(s => Array.isArray(s?.values) && s.values.every(Array.isArray))) return { created: [], updated: [], warnings: ['Không có dữ liệu Excel'] };
  const { cards, stepRows, warnings } = readWorkbook(b.sheets);
  const db = await q(`select to_jsonb(p) - 'image' j from npd_projects p`);
  const known = db.map(r => r.j), taken = new Set(), created = [], updated = [];
  const stepsNow = {};
  for (const r of await q('select project_id::text id, step_key, status from npd_steps')) (stepsNow[r.id] ||= {})[r.step_key] = r.status;

  for (const c of cards) {
    const f = c.fields, label = c.idea_code ? `${c.idea_code} ${f.product_name}` : f.product_name, name = norm(f.product_name);
    const free = known.filter(k => !taken.has(k.id));
    let k = c.idea_code && free.find(x => x.idea_code === c.idea_code);
    if (k && !k.excel && norm(k.product_name) !== name) { warnings.push(`${label}: idea code đang thuộc thẻ "${k.product_name}" tạo trên dash, bỏ qua`); continue; }
    k ||= free.find(x => x.excel?.src === c.src && x.excel.nth === c.nth && norm(x.excel.product_name) === name && (!c.idea_code || !x.excel.idea_code))
      || free.find(x => !x.excel && norm(x.product_name) === name);
    const inPlan = MONTHS.includes(monthOf(f.target_launch));
    if (!k && !inPlan) { if (c.src === '27') warnings.push(`${label}: Target Launch Date trống hoặc ngoài 03–12/2027, chưa tạo thẻ`); continue; }
    if (k) { taken.add(k.id); if (k.archived) continue; }

    const old = k?.excel || {};
    const row = stepRows.find(x => c.idea_code && x.code === c.idea_code) || stepRows.find(x => x.name === name && !x.code)
      || (old.step_name && stepRows.find(x => x.name === norm(old.step_name)));
    const steps = row ? { ...row.steps } : c.current ? { [c.current]: 'In progress' } : {};
    if (f.handover_actual) steps.pd_handover = 'Done';
    const next = { ...f, src: c.src, nth: c.nth, idea_code: c.idea_code, step_name: row ? row.name : old.step_name ?? null, steps };

    const patch = {};
    for (const key in f) if (key !== 'activity_source' && !same(f[key], old[key]) && !same(f[key], k?.[key])) patch[key] = f[key] ?? null;
    if (k && 'target_launch' in patch && !inPlan && !(patch.on_hold ?? k.on_hold)) {
      delete patch.target_launch; next.target_launch = old.target_launch ?? null;
      warnings.push(`${label}: Target Launch Date trống hoặc ngoài 03–12/2027, giữ ngày cũ`);
    }
    const was = old.steps || {}, now = stepsNow[k?.id] || {}, sp = {};
    for (const s of ORDER) {
      if (s === 'pd_handover' && 'handover_actual' in patch) continue; // saved together with the date
      let want = steps[s];
      // "Current Step" moved on in the plan tab: the step it left is finished (or not started, if it moved back)
      if (!want && was[s] === 'In progress') want = c.current && ORDER.indexOf(c.current) > ORDER.indexOf(s) ? 'Done' : 'Not yet';
      else if (!want && was[s]) want = 'Not yet';
      if (want && want !== was[s] && want !== (now[s] || 'Not yet')) sp[s] = want;
    }
    const changes = [...Object.keys(patch), ...Object.keys(sp).map(s => `step:${s}`)];
    if (k && !changes.length && k.excel && Object.keys(next).every(x => JSON.stringify(next[x] ?? null) === JSON.stringify(old[x] ?? null) || x === 'steps')
      && ORDER.every(s => same(steps[s], was[s]))) continue;
    try {
      if (!b.dry) await q('select npd_excel_card($1::text,$2::text,$3::bigint,$4::int,$5::jsonb,$6::jsonb,$7::jsonb)',
        [b.email, b.team, k?.id ?? null, c.idea_code, JSON.stringify(patch), JSON.stringify(sp), JSON.stringify(next)]);
      if (!k) created.push(label); else if (changes.length) updated.push({ name: `${k.idea_code} ${k.product_name}`, fields: changes });
    } catch (e) {
      if (!e.code) throw e;
      warnings.push(`${label}: ${['22023', 'P0002'].includes(e.code) ? e.message : 'giá trị không hợp lệ, bỏ qua'}`);
    }
  }
  return { created, updated, warnings };
}
