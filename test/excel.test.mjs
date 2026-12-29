import test from 'node:test';
import assert from 'node:assert/strict';
import { toDate, SHEETS } from '../lib/excel.js';
import { handle } from '../lib/handler.js';
import { createDb } from '../scripts/local-db.mjs';

const db = await createDb(), q = async (a, b) => (await db.query(a, b)).rows, who = { email: 'a@b.co', team: 'PD&D' };
const plan = rows => ({ name: SHEETS[0], values: [['', 'title'], ['No', 'Product \nName', 'Idea \nCode', 'Target Launch Date', 'PD&D Target Handover Date', 'Current \nStep', 'Sale Target', 'Project\nStatus'], ...rows] });
const notes = { name: SHEETS[2], values: [['Product Name', 'Idea  Code', 'Market Size US\nYTD 2026', 'Priority'], ['Alpha', 27000001, 'A: $1M', '[Mar] - 02'], ['Beta', '', 'B: $2M', '']] };
const run = async (rows, x = {}) => (await handle(q, 'POST', { op: 'sync' }, { ...who, sheets: [plan(rows), notes], ...x }))[1];
const card = async n => (await q('select * , handover_target::text h from npd_projects where product_name = $1', [n]))[0];
const st = async (n, k) => (await q('select status from npd_steps s join npd_projects p on p.id = project_id where product_name = $1 and step_key = $2', [n, k]))[0]?.status;
const A = (over = {}) => { const o = { launch: '28/03/2027', ho: '31/01/2027', step: 'Quotation', target: 'x', ...over }; return [1, 'Alpha', 27000001, o.launch, o.ho, o.step, o.target, '']; };
const B = [2, 'Beta', '', '31/05/2027', 46026, '', '', 'On hold'];

test('dates: text is dd/mm, real dates with a day up to 12 are swapped back', () => {
  assert.equal(toDate('28/2//2027'), '2027-02-28'); assert.equal(toDate('31/02/2027'), '2027-02-28'); assert.equal(toDate('04/0/1/2027'), '2027-01-04');
  assert.equal(toDate(46395), '2027-08-01'); // stored as 8 Jan 2027, typed 01/08/2027
  assert.equal(toDate(46402), '2027-01-15'); assert.equal(toDate(''), null); assert.equal(toDate('TBD'), null);
});
test('a dry run changes nothing; a sync creates cards with their code, market size, priority and step', async () => {
  assert.equal((await run([A(), B], { dry: true })).created.length, 2); assert.equal((await q('select 1 from npd_projects')).length, 0);
  await run([A(), B]);
  const a = await card('Alpha'); assert.equal(a.idea_code, 27000001); assert.equal(a.market_size, 'A: $1M'); assert.equal(a.priority_seq, '[Mar] - 02'); assert.equal(a.h, '2027-01-31');
  assert.equal(await st('Alpha', 'quotation'), 'In progress'); assert.equal((await card('Beta')).on_hold, true); assert.equal((await card('Beta')).market_size, 'B: $2M');
  assert.deepEqual(await run([A(), B]), { created: [], updated: [], warnings: (await run([A(), B])).warnings });
});
test('only cells changed in Excel are applied; edits made on the dash stay', async () => {
  const id = (await card('Alpha')).id;
  await handle(q, 'POST', { op: 'project' }, { ...who, id, patch: { sale_target: 'from dash' } });
  const r = await run([A({ ho: '15/02/2027', step: 'Mold' }), B]);
  assert.deepEqual(r.updated, [{ name: '27000001 Alpha', fields: ['handover_target', 'step:quotation', 'step:mold'] }]);
  const a = await card('Alpha'); assert.equal(a.h, '2027-02-15'); assert.equal(a.sale_target, 'from dash');
  assert.equal(await st('Alpha', 'quotation'), 'Done'); assert.equal(await st('Alpha', 'mold'), 'In progress');
});
test('bad launch dates, code clashes and deleted cards are handled', async () => {
  const r = await run([A({ ho: '15/02/2027', step: 'Mold', launch: '' }), B, [3, 'New', 27000050, '', '', '', '', '']]);
  assert.equal(r.warnings.filter(w => /ngoài 03/.test(w)).length, 2); assert.ok((await card('Alpha')).target_launch);
  const [, made] = await handle(q, 'POST', { op: 'project' }, { ...who, id: null, patch: { product_name: 'Dash', target_launch: '2027-06-01' } });
  const code = (await card('Dash')).idea_code; assert.ok(made);
  assert.match((await run([A(), B, [3, 'Other', code, '30/06/2027', '', '', '', '']])).warnings.join(), /tạo trên dash/);
  await handle(q, 'POST', { op: 'project' }, { ...who, id: (await card('Beta')).id, patch: { archived: true } });
  assert.equal((await run([A(), B])).created.length, 0);
});
