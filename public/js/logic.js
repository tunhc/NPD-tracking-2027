// Pure rules: dates, project status, schedule status. No DOM here, so it is unit-tested.
export const PLAN_YEAR = 2027;
export const MONTHS = Array.from({ length: 10 }, (_, i) => `${PLAN_YEAR}-${String(i + 3).padStart(2, '0')}`); // Mar..Dec
export const ACTIVITY = ['New Design - New pattern', 'New Design - New variation', 'New Upgrade', 'New Product', 'PVIA'];
export const TEAMS = ['PD&D', 'Sourcing', 'Sales', 'SGD'];
export const STEP_STATUS = ['Not yet', 'In progress', 'Done', 'Hold', 'Cancel'];

const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = n => String(n).padStart(2, '0');
export const monthOf = d => (d ? d.slice(0, 7) : null);
export const monthLabel = m => (m ? `${MN[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}` : '—');
export const dateLabel = d => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');
export function addMonths(m, n) {
  const t = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}
export const lastDay = m => `${m}-${pad(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate())}`;
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export function addDays(d, n) { return new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10); }
/** Sales expects to sell from the first day of the launch month. */
export const sellFrom = launch => (launch ? `${monthOf(launch)}-01` : null);

/**
 * Automatic deadlines: step -> [counted from, days]. Calendar days.
 * Change a number here and every deadline, handover limit and status follows.
 */
export const CHAIN = {
  // backwards from PD Handover
  vendor_confirmation: ['pd_handover', -1],
  sample_review: ['vendor_confirmation', -7],
  performance_test: ['sample_review', 0], // proposed
  mold: ['sample_review', -5],
  sample: ['mold', 3], // proposed
  product_design: ['mold', -15],
  rfq: ['product_design', 1],
  quotation: ['rfq', 7],
  internal_meeting: ['quotation', 2], // proposed
  financial_analysis: ['internal_meeting', 2], // proposed
  bod_approval: ['financial_analysis', 2], // proposed
  prototype_3d: ['product_design', 3], // proposed
  market_research: ['product_design', -7],
  patent_check: ['market_research', 5],
  // forwards from PD Handover
  chemical_test: ['pd_handover', 5],
  sioc_test: ['pd_handover', 5],
  technical_doc: ['pd_handover', 5],
  initial_order_plan: ['po_issued', 0], // proposed
  po_issued: ['pd_handover', 5],
  first_mass_production: ['po_issued', 30],
  shipment: ['first_mass_production', 7],
  commercialized: ['shipment', 30],
};
/** Days between PD Handover and a step when nothing was changed by hand. */
export const offset = key => (key === 'pd_handover' ? 0 : CHAIN[key][1] + offset(CHAIN[key][0]));
export const LEAD_DAYS = offset('commercialized'); // 72

/** {step: date}. A date typed by hand wins and moves the steps that count from it. */
export function deadlines(handover, steps = {}) {
  const out = { pd_handover: handover };
  const get = k => (out[k] ||= steps[k]?.due || addDays(get(CHAIN[k][0]), CHAIN[k][1]));
  Object.keys(CHAIN).forEach(get);
  return out;
}

/** The standard steps, plus the ones added to this card placed after the step they follow. */
export function stepsOf(defs, steps = {}) {
  const own = Object.values(steps).filter(s => s.name).sort((a, b) => a.step_key.slice(1) - b.step_key.slice(1));
  return defs.flatMap(d => [d, ...own.filter(s => s.after_key === d.key).map(s => ({ key: s.step_key, name: s.name, pos: d.pos, own: true }))]);
}

/** '[Mar] - 02' -> 302. Cards outside the chain follow it, by Sale Priority. */
export function priorityRank(p) {
  const m = /([a-z]{3})\W+(\d+)/i.exec(p.priority_seq || ''), i = m ? MN.findIndex(x => x.toLowerCase() === m[1].toLowerCase()) : -1;
  return i >= 0 ? (i + 1) * 100 + +m[2] : 5000 + (p.sale_priority ?? 99);
}
export const byPriority = (a, b) => priorityRank(a) - priorityRank(b) || a.idea_code - b.idea_code;

/** Latest day PD&D can hand over so the product is on sale on the 1st of the launch month. */
export const requiredHandover = launch => (launch ? addDays(sellFrom(launch), -LEAD_DAYS) : null);

/** Column of a card: the Sales plan, until a team moves it. */
export const boardMonth = p => (p.on_hold ? 'hold' : monthOf(p.board_month || p.target_launch) || 'hold');
export const moved = p => !p.on_hold && !!p.board_month && monthOf(p.board_month) !== monthOf(p.target_launch);
/** Saving a card into column m: a move back to the Sales month is no move at all. */
export const movePatch = (p, m) => (m === 'hold' ? { on_hold: true } : { on_hold: false, board_month: m === monthOf(p.target_launch) ? null : `${m}-01` });

export const SCHED = {
  delayed: { label: 'Delayed', icon: '✕', rank: 0 },
  risk: { label: 'At Risk', icon: '!', rank: 1 },
  noeta: { label: 'Chưa có ngày', icon: '?', rank: 2 },
  ok: { label: 'On Track', icon: '✓', rank: 3 },
  done: { label: 'Đã handover', icon: '★', rank: 4 },
  hold: { label: 'On Hold', icon: '‖', rank: 5 },
};

/**
 * Everything the board shows that nobody types in.
 * @param p     project row
 * @param steps {stepKey: {status, due, note}}
 * @param defs  [{key, name}] in order
 * @param today 'YYYY-MM-DD'
 */
export function evaluate(p, steps, defs, today) {
  const st = k => steps[k]?.status || 'Not yet';
  const active = defs.filter(d => st(d.key) !== 'Cancel');
  const done = active.filter(d => st(d.key) === 'Done').length;
  const lastDone = active.findLastIndex(d => st(d.key) === 'Done');
  const current = active.find(d => st(d.key) === 'In progress')
    || active.find(d => st(d.key) === 'Hold')
    || (done ? active.find((d, i) => i > lastDone) || active.find(d => st(d.key) !== 'Done') : null) || null;
  const started = active.some(d => st(d.key) !== 'Not yet');
  const project = p.on_hold ? 'On Hold' : p.handover_actual ? 'Completed' : started ? 'In Progress' : 'Not Started';

  const target = sellFrom(p.target_launch);
  const required = requiredHandover(p.target_launch);
  const eta = p.handover_actual || p.handover_target;
  const stale = !p.handover_actual && eta && today > eta; // the promised date passed: it predicts nothing
  // No PD&D date yet: show the plan that would meet the sales month
  const due = p.on_hold ? {} : eta || required ? deadlines(eta || required, steps) : {};
  const onShelf = p.on_hold || !eta || stale ? null : p.actual_launch || due.commercialized;
  const gap = target && onShelf ? daysBetween(target, onShelf) : null; // >0 = later than Sales wants
  const feasible = onShelf ? (onShelf.endsWith('-01') ? monthOf(onShelf) : addMonths(monthOf(onShelf), 1)) : null;
  for (const d of defs) if (d.own && steps[d.key].due && !p.on_hold) due[d.key] = steps[d.key].due;
  // Excel often gives only the current step, so an untouched step before it counts as passed, not late
  const curAt = defs.indexOf(current);
  const isLate = (d, i) => !(st(d.key) === 'Not yet' && i < curAt) && !p.on_hold && due[d.key] < today && !['Done', 'Cancel'].includes(st(d.key))
    && !(p.handover_actual && i <= defs.findIndex(x => x.key === 'pd_handover'));
  const late = defs.filter(isLate).map(d => d.key);

  // Schedule status compares PD&D with PD&D's own handover date. Being later than Sales wants is separate (`gap`).
  let sched, why;
  if (p.on_hold) { sched = 'hold'; why = 'Đang pending'; }
  else if (p.handover_actual) { sched = 'done'; why = `Đã handover ${dateLabel(p.handover_actual)}`; }
  else if (!p.handover_target) { sched = 'noeta'; why = 'PD&D chưa điền ngày handover'; }
  else if (stale) { sched = 'delayed'; why = `Đã quá ngày handover ${dateLabel(p.handover_target)}`; }
  else if (late.length) { sched = 'risk'; why = `${late.length} step đã quá deadline`; }
  else if (p.risk_flag) { sched = 'risk'; why = 'PD&D tự báo rủi ro'; }
  else { sched = 'ok'; why = 'Đúng tiến độ handover'; }
  const vsSales = p.on_hold ? null : gap == null ? 'none' : gap > 0 ? 'late' : 'ok';
  // Month the product can really be sold; when PD&D is early, still the month Sales asked for. Cards do not move to it by themselves.
  const month = !feasible ? null : target && feasible < monthOf(target) ? monthOf(target) : feasible;

  return { project, sched, why, target, required, eta, onShelf, gap, vsSales, feasible, month, current, done, total: active.length, due, late };
}
