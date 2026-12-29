import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/js/logic.js';
const defs = ['a', 'b', 'pd_handover', 'z'].map(key => ({ key, name: key }));
const base = { target_launch: '2027-05-01', handover_target: '2027-03-31', handover_actual: null, on_hold: false, risk_flag: false };
const ev = (p, s = {}, today = '2026-12-29') => L.evaluate({ ...base, ...p }, s, defs, today);

test('handover deadline is the end of launch month minus 2', () => {
  assert.equal(L.requiredHandover('2027-05-01'), '2027-03-31');
  assert.equal(L.requiredHandover('2027-04-30'), '2027-02-28');
  assert.equal(L.requiredHandover('2027-03-28'), '2027-01-31');
});
test('months run Mar..Dec', () => { assert.equal(L.MONTHS[0], '2027-03'); assert.equal(L.MONTHS.at(-1), '2027-12'); });
test('moving month clamps the day', () => {
  assert.equal(L.moveToMonth('2027-05-31', '2027-06'), '2027-06-30');
  assert.equal(L.moveToMonth(null, '2027-06'), '2027-06-30');
});
test('schedule status', () => {
  assert.equal(ev({}).sched, 'ok');
  const r = ev({ handover_target: '2027-04-15' });
  assert.equal(r.sched, 'risk'); assert.equal(r.gap, 15); assert.equal(r.feasible, '2027-06');
  assert.equal(ev({ handover_target: null }).sched, 'noeta');
  assert.equal(ev({ risk_flag: true }).sched, 'risk');
  assert.equal(ev({}, {}, '2027-04-01').sched, 'delayed');
  const old = ev({ handover_target: '2026-02-28' });
  assert.equal(old.sched, 'delayed'); assert.equal(old.gap, null); assert.equal(old.feasible, null);
  assert.equal(ev({ on_hold: true }).sched, 'hold');
  assert.equal(ev({ handover_actual: '2027-04-05' }).sched, 'done');
  assert.equal(ev({}, { a: { status: 'In progress', due: '2026-12-01' } }).sched, 'risk');
});
test('project status and current step are derived from steps', () => {
  assert.equal(ev({}).project, 'Not Started'); assert.equal(ev({}).current, null);
  const r = ev({}, { a: { status: 'Done' }, z: { status: 'N/A' } });
  assert.equal(r.project, 'In Progress'); assert.equal(r.current.key, 'b'); assert.equal(r.done, 1); assert.equal(r.total, 3);
  assert.equal(ev({}, { a: { status: 'Done' }, z: { status: 'In progress' } }).current.key, 'z');
  assert.equal(ev({ handover_actual: '2027-01-01' }).project, 'Completed');
});
