import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../lib/handler.js';
import { createDb } from '../scripts/local-db.mjs';

const db = await createDb();
const save = (id, patch, email = 'lan@example.com', team = 'Sales') =>
  db.query('select npd_save_project($1,$2,$3,$4) id', [email, team, id, JSON.stringify(patch)]).then(r => r.rows[0].id);
const step = (id, key, patch) =>
  db.query('select npd_save_step($1,$2,$3,$4,$5)', ['bao@example.com', 'PD&D', id, key, JSON.stringify(patch)]);
const get = async id => (await db.query('select * from npd_projects where id=$1', [id])).rows[0];
const status = async (id, k) => (await db.query('select status from npd_steps where project_id=$1 and step_key=$2', [id, k])).rows[0]?.status;
const id = await save(null, { product_name: 'A', target_launch: '2027-05-31' });

test('idea codes are assigned in sequence and cannot be set', async () => {
  assert.equal((await get(id)).idea_code, 27000001);
  const b = await save(null, { product_name: 'B', target_launch: '2027-06-30', idea_code: 5 });
  assert.equal((await get(b)).idea_code, 27000002);
});
test('a patch changes only the given keys, logs before/after, blanks become null', async () => {
  await save(id, { market: 'US', sku_qty: 3 });
  await save(id, { market: '' });
  const p = await get(id);
  assert.equal(p.market, null);
  assert.equal(p.sku_qty, 3);
  const l = (await db.query('select actor, team, changes from npd_log where project_id=$1 order by id desc limit 1', [id])).rows[0];
  assert.deepEqual(l, { actor: 'lan', team: 'Sales', changes: [{ f: 'market', from: 'US', to: null }] });
});
test('invalid email, team, month, activity and step status are refused', async () => {
  await assert.rejects(save(id, { market: 'x' }, 'nope'), /Email/);
  await assert.rejects(save(id, { market: 'x' }, 'a@b.co', 'HR'), /Team/);
  await assert.rejects(save(id, { target_launch: '2027-01-31' }), /launch_in_plan/);
  await assert.rejects(save(id, { target_launch: null }), /launch_in_plan/);
  await assert.rejects(save(id, { activity_type: 'Other' }));
  await assert.rejects(step(id, 'mold', { status: 'Maybe' }));
});
test('On Hold keeps the launch date', async () => {
  await save(id, { on_hold: true });
  const p = await get(id);
  assert.equal(p.on_hold, true);
  assert.ok(p.target_launch);
  await save(id, { on_hold: false });
});
test('PD Handover step and actual handover date stay in sync both ways', async () => {
  await step(id, 'pd_handover', { status: 'Done' });
  assert.ok((await get(id)).handover_actual);
  await step(id, 'pd_handover', { status: 'In progress' });
  assert.equal((await get(id)).handover_actual, null);
  await save(id, { handover_actual: '2027-02-01' });
  assert.equal(await status(id, 'pd_handover'), 'Done');
  await save(id, { handover_actual: null });
  assert.equal(await status(id, 'pd_handover'), 'In progress');
});
test('own steps can be added, edited and removed; standard ones only cancelled', async () => {
  const add = (n, a) => db.query('select npd_add_step($1,$2,$3,$4,$5) k', ['a@b.co', 'SGD', id, n, a]).then(r => r.rows[0].k);
  const drop = k => db.query('select npd_drop_step($1,$2,$3,$4)', ['a@b.co', 'SGD', id, k]);
  const k = await add('Logo', 'mold'); assert.equal(k, 'x1'); assert.equal(await add('B', 'mold'), 'x2');
  await step(id, k, { status: 'Done', due: '2027-02-01' }); assert.equal(await status(id, k), 'Done');
  await step(id, 'mold', { status: 'Cancel' }); assert.equal(await status(id, 'mold'), 'Cancel');
  await drop(k); assert.equal(await status(id, k), undefined);
  await assert.rejects(drop('mold'), /Cancel/); await assert.rejects(add(' ', 'mold')); await assert.rejects(add('C', 'nope')); await assert.rejects(step(id, 'x9', { status: 'Done' }));
});
test('moving a card keeps the Sales plan and records the team', async () => {
  const plan = String((await get(id)).target_launch);
  await save(id, { board_month: '2027-07-01' }, 'bao@example.com', 'PD&D');
  const p = await get(id); assert.equal(p.moved_by, 'bao · PD&D'); assert.equal(String(p.target_launch), plan);
  await save(id, { market: 'EU' }, 'lan@example.com', 'Sales'); assert.equal((await get(id)).moved_by, 'bao · PD&D');
  await assert.rejects(save(id, { board_month: '2028-01-01' }));
  const [, l] = await handle(async (q, a) => (await db.query(q, a)).rows, 'GET', { op: 'impact' });
  assert.equal(l[0].f, 'board_month'); assert.equal(l[0].team, 'PD&D'); assert.equal(l[0].to, '2027-07-01'); assert.doesNotMatch(JSON.stringify(l), /@/);
});
test('API: hides emails, reports readable errors, refuses unknown operations and a second import', async () => {
  const q = async (sql, a) => (await db.query(sql, a)).rows;
  const who = { email: 'lan@example.com', team: 'SGD' };
  const [, data] = await handle(q, 'GET', { op: 'data' });
  assert.equal(data.defs.length, 23); assert.equal(data.projects.length, 2);
  assert.match(data.projects[0].target_launch, /^2027-\d\d-\d\d$/); assert.ok(!('image' in data.projects[0]));
  const [, log] = await handle(q, 'GET', { op: 'log', id: String(id) });
  assert.ok(log.length); assert.doesNotMatch(JSON.stringify(log), /@/);
  assert.equal((await handle(q, 'POST', { op: 'project' }, { ...who, id, patch: { target_launch: '2028-01-01' } }))[0], 400);
  assert.match((await handle(q, 'POST', { op: 'project' }, { email: 'x', team: 'SGD', id, patch: { market: 'x' } }))[1].message, /Email/);
  assert.equal((await handle(q, 'GET', { op: 'constructor' }))[0], 404);
  assert.equal((await handle(q, 'GET', { op: 'project' }))[0], 404);
  assert.equal((await handle(q, 'POST', { op: 'import' }, { ...who, rows: [] }))[0], 400);
});
