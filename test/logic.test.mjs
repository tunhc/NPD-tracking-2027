import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/js/logic.js';
const defs = ['a', 'b', 'pd_handover', 'z'].map(key => ({ key, name: key }));
const base = { target_launch: '2027-05-01', handover_target: '2027-03-31', handover_actual: null, on_hold: false, risk_flag: false };
const ev = (p, s = {}, today = '2026-12-29') => L.evaluate({ ...base, ...p }, s, defs, today);

test('automatic deadlines, counted from a handover on 31/03', () => {
  const d = L.deadlines('2027-03-31');
  assert.deepEqual(Object.fromEntries(Object.keys(L.CHAIN).map(k => [k, L.offset(k)])), {
    vendor_confirmation: -1, sample_review: -8, performance_test: -8, mold: -13, sample: -10, product_design: -28,
    rfq: -27, quotation: -20, internal_meeting: -18, financial_analysis: -16, bod_approval: -14, prototype_3d: -25,
    market_research: -35, patent_check: -30, chemical_test: 5, sioc_test: 5, technical_doc: 5, initial_order_plan: 5,
    po_issued: 5, first_mass_production: 35, shipment: 42, commercialized: 72 });
  assert.equal(d.vendor_confirmation, '2027-03-30'); assert.equal(d.po_issued, '2027-04-05'); assert.equal(d.commercialized, '2027-06-11');
});
test('a hand-typed deadline moves only the steps that count from it', () => {
  const d = L.deadlines('2027-03-31', { po_issued: { due: '2027-04-15' } });
  assert.equal(d.commercialized, '2027-06-21'); assert.equal(d.chemical_test, '2027-04-05');
});
test('handover limit is 72 days before the 1st of the launch month', () => {
  assert.equal(L.requiredHandover('2027-05-31'), '2027-02-18');
  assert.equal(L.requiredHandover('2027-03-28'), '2026-12-19');
});
test('months run Mar..Dec', () => { assert.equal(L.MONTHS[0], '2027-03'); assert.equal(L.MONTHS.at(-1), '2027-12'); });
test('status follows PD&D own handover; lateness against Sales is separate', () => {
  const ok = ev({ handover_target: '2027-02-18' });
  assert.equal(ok.sched, 'ok'); assert.equal(ok.onShelf, '2027-05-01'); assert.equal(ok.gap, 0); assert.equal(ok.month, '2027-05'); assert.equal(ok.vsSales, 'ok');
  const r = ev({ handover_target: '2027-03-31' });
  assert.equal(r.sched, 'ok'); assert.equal(r.gap, 41); assert.equal(r.vsSales, 'late'); assert.equal(r.month, '2027-07');
  const early = ev({ handover_target: '2027-01-05' }, {}, '2026-11-01');
  assert.equal(early.feasible, '2027-04'); assert.equal(early.month, '2027-05'); // Sales asked for May
  assert.equal(ev({ handover_target: null }).sched, 'noeta'); assert.equal(ev({ handover_target: null }).vsSales, 'none');
  assert.equal(ev({ risk_flag: true }).sched, 'risk');
  const old = ev({ handover_target: '2026-02-28' });
  assert.equal(old.sched, 'delayed'); assert.equal(old.gap, null); assert.equal(old.month, null);
  const h = ev({ on_hold: true }); assert.equal(h.sched, 'hold'); assert.equal(h.vsSales, null); assert.deepEqual(h.late, []);
  assert.equal(ev({ handover_actual: '2027-02-10' }).sched, 'done');
  // market_research is due 2027-01-14 for this handover
  const defs2 = ['market_research', 'pd_handover'].map(key => ({ key, name: key })), t = '2027-01-15', q = { ...base, handover_target: '2027-02-18' };
  assert.deepEqual(L.evaluate(q, {}, defs2, t).late, ['market_research']); assert.equal(L.evaluate(q, {}, defs2, t).sched, 'risk');
  for (const status of ['Done', 'Cancel']) assert.deepEqual(L.evaluate(q, { market_research: { status } }, defs2, t).late, []);
});
test('an untouched step before the current one is not reported late', () => {
  const d = ['market_research', 'mold', 'pd_handover'].map(key => ({ key, name: key })), p = { ...base, handover_target: '2027-01-31' };
  assert.deepEqual(L.evaluate(p, { mold: { status: 'In progress' } }, d, '2026-12-29').late, []);
  assert.deepEqual(L.evaluate(p, { mold: { status: 'In progress' } }, d, '2027-01-19').late, ['mold']);
});
test('cards follow the priority chain, then Sale Priority', () => {
  const l = [{ idea_code: 5, sale_priority: 2 }, { idea_code: 4, sale_priority: 1 }, { idea_code: 3, priority_seq: '[Apr] - 01', sale_priority: 1 },
    { idea_code: 2, priority_seq: '[Mar] - 08' }, { idea_code: 1, priority_seq: '[Mar] - 02' }, { idea_code: 6 }];
  assert.deepEqual(l.sort(L.byPriority).map(x => x.idea_code), [1, 2, 3, 4, 5, 6]);
});
test('a step added to one card sits after its step and can be late', () => {
  const s = { x1: { step_key: 'x1', name: 'Logo', after_key: 'a', due: '2026-12-01' } }, d = L.stepsOf(defs, s);
  assert.deepEqual(d.map(x => x.key), ['a', 'x1', 'b', 'pd_handover', 'z']);
  const e = L.evaluate(base, s, d, '2026-12-29'); assert.deepEqual(e.late, ['x1']); assert.equal(e.total, 5);
});
test('project status and current step are derived from steps', () => {
  assert.equal(ev({}).project, 'Not Started'); assert.equal(ev({}).current, null);
  const r = ev({}, { a: { status: 'Done' }, z: { status: 'Cancel' } });
  assert.equal(r.project, 'In Progress'); assert.equal(r.current.key, 'b'); assert.equal(r.done, 1); assert.equal(r.total, 3);
  assert.equal(ev({}, { a: { status: 'Done' }, z: { status: 'In progress' } }).current.key, 'z');
  assert.equal(ev({ handover_actual: '2027-01-01' }).project, 'Completed');
});
test('cards stay in the Sales plan month until a team moves them', () => {
  const p = { target_launch: '2027-03-28', handover_target: '2027-01-31' };
  assert.equal(L.boardMonth(p), '2027-03'); assert.equal(L.moved(p), false);
  const m = { ...p, ...L.movePatch(p, '2027-05') }; assert.equal(L.boardMonth(m), '2027-05'); assert.equal(L.moved(m), true); assert.equal(m.target_launch, p.target_launch);
  assert.equal(L.movePatch(m, '2027-03').board_month, null); assert.equal(L.boardMonth({ ...m, on_hold: true }), 'hold');
});
