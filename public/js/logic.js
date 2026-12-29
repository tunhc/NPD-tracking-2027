// Pure rules: dates, project status, schedule status. No DOM here, so it is unit-tested.
export const PLAN_YEAR = 2027;
export const MONTHS = Array.from({ length: 10 }, (_, i) => `${PLAN_YEAR}-${String(i + 3).padStart(2, '0')}`); // Mar..Dec
export const LEAD_MONTHS = 2; // PD&D must hand over 2 months before the sales launch month
export const ACTIVITY = ['New Design - New pattern', 'New Design - New variation', 'New Upgrade', 'New Product', 'PVIA'];
export const TEAMS = ['PD&D', 'Sourcing', 'Sales', 'SGD'];
export const STEP_STATUS = ['Not yet', 'In progress', 'Done', 'Hold', 'N/A'];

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
export function moveToMonth(date, m) { // keep the day of month when it exists
  const end = lastDay(m);
  if (!date) return end;
  const d = `${m}-${date.slice(8, 10)}`;
  return d > end ? end : d;
}

/** Latest day PD&D can hand over and still meet the sales month. */
export const requiredHandover = launch => (launch ? lastDay(addMonths(monthOf(launch), -LEAD_MONTHS)) : null);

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
  const active = defs.filter(d => st(d.key) !== 'N/A');
  const done = active.filter(d => st(d.key) === 'Done').length;
  const lastDone = active.findLastIndex(d => st(d.key) === 'Done');
  const current = active.find(d => st(d.key) === 'In progress')
    || active.find(d => st(d.key) === 'Hold')
    || (done ? active.find((d, i) => i > lastDone) || active.find(d => st(d.key) !== 'Done') : null) || null;
  const started = active.some(d => st(d.key) !== 'Not yet');
  const lateSteps = active.filter(d => steps[d.key]?.due && steps[d.key].due < today && st(d.key) !== 'Done').length;

  const project = p.on_hold ? 'On Hold' : p.handover_actual ? 'Completed' : started ? 'In Progress' : 'Not Started';

  const required = requiredHandover(p.target_launch);
  const eta = p.handover_actual || p.handover_target;
  const stale = !p.handover_actual && eta && today > eta; // the promised date passed: it no longer says anything
  const gap = required && eta && !stale ? daysBetween(required, eta) : null; // >0 = PD&D later than Sales needs
  const feasible = eta && !stale ? addMonths(monthOf(eta), LEAD_MONTHS) : null;

  let sched, why;
  if (p.on_hold) { sched = 'hold'; why = 'Đang pending'; }
  else if (p.handover_actual) {
    sched = 'done';
    why = gap > 0 ? `Handover trễ ${gap} ngày so với mốc Sales cần` : 'Handover kịp mốc Sales cần';
  } else if (required && today > required) { sched = 'delayed'; why = `Đã quá mốc phải handover ${dateLabel(required)}`; }
  else if (p.handover_target && today > p.handover_target) { sched = 'delayed'; why = `Đã quá ngày PD&D dự kiến ${dateLabel(p.handover_target)}`; }
  else if (!p.handover_target) { sched = 'noeta'; why = 'PD&D chưa điền ngày handover'; }
  else if (gap > 0) { sched = 'risk'; why = `PD&D dự kiến trễ ${gap} ngày, sớm nhất bán được ${monthLabel(feasible)}`; }
  else if (lateSteps) { sched = 'risk'; why = `${lateSteps} step đã quá hạn`; }
  else if (p.risk_flag) { sched = 'risk'; why = 'PD&D tự báo rủi ro'; }
  else { sched = 'ok'; why = gap === 0 ? 'PD&D dự kiến vừa kịp mốc' : `PD&D dự kiến sớm hơn mốc ${-gap} ngày`; }

  return { project, sched, why, required, eta, gap, feasible, current, done, total: active.length, lateSteps };
}
