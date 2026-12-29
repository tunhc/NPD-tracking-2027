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
test('schedule status', () => {
  const ok = ev({ handover_target: '2027-02-18' });
  assert.equal(ok.sched, 'ok'); assert.equal(ok.onShelf, '2027-05-01'); assert.equal(ok.gap, 0); assert.equal(ok.feasible, '2027-05');
  const r = ev({ handover_target: '2027-03-31' });
  assert.equal(r.sched, 'risk'); assert.equal(r.gap, 41); assert.equal(r.feasible, '2027-07');
  assert.equal(ev({ handover_target: null }).sched, 'noeta');
  assert.equal(ev({ handover_target: '2027-02-18', risk_flag: true }).sched, 'risk');
  assert.equal(ev({}, {}, '2027-02-19').sched, 'delayed');
  const old = ev({ handover_target: '2026-02-28' });
  assert.equal(old.sched, 'delayed'); assert.equal(old.gap, null); assert.equal(old.feasible, null);
  const h = ev({ on_hold: true }); assert.equal(h.sched, 'hold'); assert.deepEqual(h.late, []);
  assert.equal(ev({ handover_actual: '2027-02-10' }).sched, 'done');
  // market_research is due 2027-01-14 for this handover
  const defs2 = ['market_research', 'pd_handover'].map(key => ({ key, name: key }));
  const late = L.evaluate({ ...base, handover_target: '2027-02-18' }, {}, defs2, '2027-01-15');
  assert.deepEqual(late.late, ['market_research']); assert.equal(late.sched, 'risk');
  assert.deepEqual(L.evaluate({ ...base, handover_target: '2027-02-18' }, { market_research: { status: 'Done' } }, defs2, '2027-01-15').late, []);
});
test('project status and current step are derived from steps', () => {
  assert.equal(ev({}).project, 'Not Started'); assert.equal(ev({}).current, null);
  const r = ev({}, { a: { status: 'Done' }, z: { status: 'N/A' } });
  assert.equal(r.project, 'In Progress'); assert.equal(r.current.key, 'b'); assert.equal(r.done, 1); assert.equal(r.total, 3);
  assert.equal(ev({}, { a: { status: 'Done' }, z: { status: 'In progress' } }).current.key, 'z');
  assert.equal(ev({ handover_actual: '2027-01-01' }).project, 'Completed');
});
