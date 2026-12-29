import * as api from './api.js';
import { readXlsx } from './xlsx.js';
import {
  MONTHS, ACTIVITY, TEAMS, STEP_STATUS, SCHED, LEAD_DAYS,
  evaluate, monthOf, monthLabel, dateLabel, lastDay, daysBetween, requiredHandover, sellFrom, stepsOf, byPriority, priorityRank, boardMonth, moved, movePatch,
} from './logic.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayVN = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const UKEY = 'npd-user';

let user = readUser(), defs = [], rows = [], steps = {}, images = new Map(), stamp = null;
let sort = { k: 'prio', dir: 1 }, open = null; // open = {id, tab} while a card is shown

function readUser() {
  try { const u = JSON.parse(localStorage.getItem(UKEY)); return u?.email && TEAMS.includes(u.team) ? u : null; } catch { return null; }
}

const M = $('main');

/* ---------- data ---------- */
async function refresh() {
  const data = await api.loadData();
  defs = data.defs;
  steps = {};
  for (const x of data.steps) (steps[x.project_id] ||= {})[x.step_key] = x;
  const today = todayVN();
  rows = data.projects.map(x => ({ ...x, ev: evaluate(x, steps[x.id] || {}, stepsOf(defs, steps[x.id]), today) }));
  stamp = data.stamp;
  const need = rows.filter(r => r.image_rev !== images.get(r.id)?.image_rev).map(r => r.id);
  render();
  for (let i = 0; i < need.length; i += 30) {
    for (const im of await api.loadImages(need.slice(i, i + 30))) images.set(im.id, im);
    for (const el of document.querySelectorAll('[data-img]')) paint(el);
  }
}
const pic = id => {
  const src = images.get(id)?.image;
  return src ? `<img src="${esc(src)}" alt="">` : images.has(id) ? 'No image' : '';
};
function paint(el) { const h = pic(+el.dataset.img); if (el.innerHTML !== h) el.innerHTML = h; }
const ph = id => `<div class="ph" data-img="${id}">${pic(id)}</div>`;

let busy = false;
async function poll() {
  if (document.hidden || busy || dragId) return;
  try { if ((await api.latest()) !== stamp && !busy) { await refresh(); if (open?.id) refreshCard(); } } catch { /* next tick */ }
}

async function write(fn, okMsg) {
  busy = true;
  try { const r = await fn(); await refresh(); if (okMsg) toast(okMsg); return r ?? true; }
  catch (e) { toast(e.message, true); return false; }
  finally { busy = false; }
}

let tt;
function toast(t, err) {
  const el = $('toast');
  if (el.matches(':popover-open')) el.hidePopover();
  el.textContent = t; el.className = `toast${err ? ' err' : ''}`;
  el.showPopover(); // popovers sit above an open modal dialog
  clearTimeout(tt); tt = setTimeout(() => el.hidePopover(), err ? 5000 : 2200);
}

/* ---------- login ---------- */
function renderWho() {
  $('who').innerHTML = user
    ? `<span><b>${esc(user.email)}</b> · ${esc(user.team)}</span><button class="link" id="bout" type="button">Đăng xuất</button>`
    : '<button class="btn ghost" id="bin" type="button">Đăng nhập để chỉnh sửa</button>';
  if ($('bin')) $('bin').onclick = () => login();
  if ($('bout')) $('bout').onclick = () => { localStorage.removeItem(UKEY); user = null; renderWho(); render(); };
}
let afterLogin = null;
function login(next) {
  afterLogin = next || null;
  const d = $('login');
  d.innerHTML = `<form class="lf"><h2 id="ltitle">Đăng nhập để chỉnh sửa</h2>
    <label>Email<input name="email" type="email" required autocomplete="email" placeholder="ten@congty.com" maxlength="200"></label>
    <fieldset class="teams"><legend>Team</legend>${TEAMS.map(t => `<label><input type="radio" name="team" value="${esc(t)}" required>${esc(t)}</label>`).join('')}</fieldset>
    <p>Mỗi thay đổi sẽ được ghi lại kèm email và team của bạn.</p>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" type="button" id="lcancel">Hủy</button><button class="btn">Đăng nhập</button></div></form>`;
  d.showModal();
  $('lcancel').onclick = () => d.close();
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    user = { email: f.get('email').trim().toLowerCase(), team: f.get('team') };
    localStorage.setItem(UKEY, JSON.stringify(user));
    d.close(); renderWho(); render();
    if (open) drawCard();
    afterLogin?.();
  };
}

/* ---------- filters ---------- */
const F = { q: $('fq'), pl: $('fpl'), sched: $('fsched'), act: $('fact'), gap: $('fgap') };
function fillFilters() {
  const keep = Object.fromEntries(Object.entries(F).map(([k, el]) => [k, el.value]));
  const opt = (v, l = v) => `<option value="${esc(v)}">${esc(l)}</option>`;
  F.pl.innerHTML = opt('', 'Tất cả product line') + [...new Set(rows.map(r => r.product_line || ''))].filter(Boolean).sort().map(x => opt(x)).join('');
  F.sched.innerHTML = opt('', 'Tất cả schedule status') + Object.entries(SCHED).map(([k, v]) => opt(k, v.label)).join('');
  F.act.innerHTML = opt('', 'Tất cả activity type') + ACTIVITY.map(x => opt(x)).join('') + opt('-', 'Chưa chọn loại');
  for (const k in F) F[k].value = keep[k];
  for (const k in F) if (F[k].value !== keep[k]) F[k].value = '';
}
function visible(r, skipSched) {
  const q = F.q.value.trim().toLowerCase();
  return (!q || `${r.product_name} ${r.idea_code} ${r.product_line || ''}`.toLowerCase().includes(q))
    && (!F.pl.value || r.product_line === F.pl.value)
    && (skipSched || !F.gap.value || r.ev.vsSales === F.gap.value)
    && (skipSched || !F.sched.value || r.ev.sched === F.sched.value)
    && (!F.act.value || (F.act.value === '-' ? !r.activity_type : r.activity_type === F.act.value));
}

/* ---------- pages ---------- */
const page = () => (location.hash === '#overview' ? 'overview' : 'board');
const pill = s => `<span class="pill s-${s}"><i>${SCHED[s].icon}</i>${SCHED[s].label}</span>`;
const pct = e => (e.total ? Math.round((e.done / e.total) * 100) : 0);

function render() {
  fillFilters();
  document.querySelectorAll('[data-page]').forEach(a => (a.dataset.page === page() ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const vis = rows.filter(r => visible(r));
  $('count').textContent = vis.length === rows.length ? `${rows.length} sản phẩm` : `${vis.length}/${rows.length} sản phẩm`;
  $('fclear').hidden = !Object.values(F).some(el => el.value);
  if (!rows.length) { M.innerHTML = emptyHTML(); return; }
  const old = $('main').firstElementChild, pos = old ? [old.scrollLeft, old.scrollTop, old.className] : null;
  $('main').innerHTML = page() === 'board' ? boardHTML(vis) : overviewHTML(vis);
  if (page() === 'overview') loadImpact();
  const now = $('main').firstElementChild;
  if (pos && now.className === pos[2]) { now.scrollLeft = pos[0]; now.scrollTop = pos[1]; }
}

const salesCol = r => (r.on_hold || !MONTHS.includes(monthOf(r.target_launch)) ? 'hold' : monthOf(r.target_launch));
const pddCol = r => (r.on_hold ? null : r.ev.month);
const colOf = boardMonth;
const colName = m => (m === 'hold' ? 'On Hold' : monthLabel(m));
const dayVN = t => dateLabel(new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }));
const movedText = r => (!r.moved_by || !(r.on_hold || moved(r)) ? '' : `<div class="mv"><b>${esc(r.moved_by)}</b> ${r.on_hold ? 'chuyển On Hold' : `dời ${monthLabel(monthOf(r.target_launch))} → ${monthLabel(boardMonth(r))}`}, ${dayVN(r.moved_at)}</div>`);
const vsText = r => {
  const e = r.ev;
  if (r.on_hold) return r.target_launch ? `Sales plan ${monthLabel(monthOf(r.target_launch))} trước khi hold` : '';
  const m = `Sales plan ${monthLabel(monthOf(r.target_launch))}`;
  return e.vsSales === 'late' ? `<span class="bad">${m}, trễ ${e.gap} ngày</span>` : e.vsSales === 'ok' ? `${m}, kịp` : m;
};
const seqTag = r => (r.priority_seq ? `<span class="seq" title="Ưu tiên">${esc(r.priority_seq.replace(/[[\]]/g, '').replace(/\s*-\s*/, '-'))}</span>` : '');

function cardHTML(r) {
  const e = r.ev;
  const note = ['risk', 'delayed', 'noeta'].includes(e.sched) ? `<div class="why">${esc(e.why)}</div>` : '';
  return `<div class="card" role="button" tabindex="0" draggable="${!!user}" data-id="${r.id}">
    <div class="chead">${ph(r.id)}<div><div class="nm">${esc(r.product_name)}</div>
      <div class="sub">${r.idea_code}${r.product_line ? ` · ${esc(r.product_line)}` : ''}${r.sku_qty != null ? ` · <span class="nw">${r.sku_qty} SKU</span>` : ''}</div></div></div>
    <div class="row">${pill(e.sched)}${seqTag(r)}</div>${note}
    <div class="why">${r.on_hold ? '' : `${r.handover_actual ? 'Đã handover' : 'Handover'} ${dateLabel(e.eta)}<br>`}${vsText(r)}</div>${movedText(r)}
    <div class="row"><span class="step">${esc(e.current ? e.current.name : e.project)}</span><span>${e.done}/${e.total}</span></div>
    <div class="prog"><b style="width:${pct(e)}%"></b></div></div>`;
}

const emptyHTML = () => `<div class="msg"><h2>Chưa có sản phẩm nào</h2><p>Nạp file dữ liệu ban đầu (.json) "Cập nhật từ Excel", hoặc "Thêm sản phẩm".</p>${user ? '<label class="btn filebtn">Nạp dữ liệu<input type="file" id="seed" accept=".json,application/json" hidden></label>' : '<button class="btn" type="button" id="seedlogin">Đăng nhập để nạp dữ liệu</button>'}</div>`;

function boardHTML(vis) {
  const today = todayVN();
  return `<div class="board">${[...MONTHS, 'hold'].map(m => {
    const list = vis.filter(r => colOf(r) === m).sort(byPriority), sku = list.reduce((n, r) => n + (r.sku_qty || 0), 0);
    const due = m === 'hold' ? null : requiredHandover(sellFrom(m));
    return `<section class="colm${m === 'hold' ? ' holdc' : ''}" data-m="${m}" aria-label="${colName(m)}">
      <div class="mh"><h2>${colName(m)}<small>${list.length} SP · ${sku} SKU</small></h2>
      <p class="${due && due < today ? 'past' : ''}">${due ? `${due < today ? 'Đã qua hạn handover' : 'Hạn handover'} ${dateLabel(due)}` : 'Đang pending, chưa chốt lại tháng'}</p></div>
      <div class="cards">${list.map(cardHTML).join('') || `<div class="empty">${user ? 'Kéo thẻ vào đây' : 'Chưa có sản phẩm'}</div>`}</div></section>`;
  }).join('')}</div>`;
}

const VS = [['ok', 'Kịp tháng Sales', 'ok'], ['none', 'Chưa tính được', 'noeta'], ['late', 'Trễ so với Sales', 'delayed']];
const COLUMNS = [
  ['prio', 'Ưu tiên', r => priorityRank(r)],
  ['idea_code', 'Idea code', r => r.idea_code],
  ['product_name', 'Sản phẩm', r => r.product_name.toLowerCase()],
  ['target_launch', 'Sales plan', r => (r.on_hold ? '9' : r.target_launch || '9')],
  ['eta', 'PD&D handover', r => r.ev.eta || '9'],
  ['shelf', 'Lên kệ dự kiến', r => r.ev.onShelf || '9'],
  ['gap', 'So với Sales', r => (r.on_hold ? -1e6 : r.ev.gap ?? -1e5)],
  ['feasible', 'Kịp bán từ', r => r.ev.feasible || '9'],
  ['step', 'Step hiện tại', r => r.ev.current?.pos ?? 0],
  ['project', 'Project status', r => r.ev.project],
  ['sched', 'Schedule status', r => SCHED[r.ev.sched].rank],
];
const gapText = r => {
  const g = r.ev.gap;
  return r.on_hold || g == null ? '—' : g > 0 ? `<span class="bad">Trễ ${g} ngày</span>` : g === 0 ? 'Vừa kịp' : `Sớm ${-g} ngày`;
};

/* Who changed what against the Sales plan */
let impact = null, impactTeam = '', impactStamp;
async function loadImpact() {
  if (impactStamp === stamp) return;
  impactStamp = stamp;
  try { impact = await api.loadImpact(); } catch { impactStamp = null; return; }
  if ($('impact')) $('impact').innerHTML = impactHTML();
}
const monthsApart = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + +b.slice(5, 7) - +a.slice(5, 7);
const shift = (n, unit) => (n ? `<span class="${n > 0 ? 'bad' : ''}">${n > 0 ? 'Trễ thêm' : 'Sớm hơn'} ${Math.abs(n)} ${unit}</span>` : '—');
function impactRow(x) {
  const r = rows.find(p => p.id === x.project_id); if (!r) return '';
  const plan = r.target_launch, mon = v => monthLabel(monthOf(v || plan));
  const [what, effect] = x.f === 'board_month' ? [`Dời thẻ ${mon(x.from)} → ${mon(x.to)}`, plan ? shift(monthsApart(x.from || plan, x.to || plan), 'tháng') : '—']
    : x.f === 'on_hold' ? [x.to ? 'Chuyển On Hold' : 'Bỏ On Hold', x.to ? '<span class="bad">Tạm dừng</span>' : 'Chạy lại']
    : x.f === 'target_launch' ? [`Sales plan ${dateLabel(x.from)} → ${dateLabel(x.to)}`, 'Đổi Sales plan']
    : [`${x.f === 'handover_target' ? 'Ngày handover dự kiến' : 'Ngày handover thực tế'} ${dateLabel(x.from)} → ${dateLabel(x.to)}`, x.from && x.to ? shift(daysBetween(x.from, x.to), 'ngày') : '—'];
  return `<tr data-id="${r.id}"><td class="n">${new Date(x.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })}</td><td class="n"><b>${esc(x.team)}</b> · ${esc(x.actor)}</td>
    <td><button type="button" class="nmb">${esc(r.product_name)}</button></td><td>${what}</td><td class="n">${effect}</td></tr>`;
}
function impactHTML() {
  const l = impact || [], shown = l.filter(x => !impactTeam || x.team === impactTeam);
  return `<h2>Team nào làm thay đổi so với Sales plan</h2><p>Ghi lại mỗi lần dời thẻ, On Hold, đổi ngày handover hoặc đổi Sales plan.</p>
    <div class="teamf">${['', ...TEAMS].map(t => `<button type="button" class="btn ghost" data-team="${esc(t)}" aria-pressed="${impactTeam === t}">${esc(t || 'Tất cả')} <b>${l.filter(x => !t || x.team === t).length}</b></button>`).join('')}</div>
    <div class="tw imp"><table><thead><tr><th>Lúc</th><th>Team</th><th>Sản phẩm</th><th>Thay đổi</th><th>Ảnh hưởng</th></tr></thead><tbody>${shown.map(impactRow).join('') || `<tr><td colspan="5" class="empty">${impact ? 'Chưa có thay đổi nào' : 'Đang tải…'}</td></tr>`}</tbody></table></div>`;
}

function overviewHTML(vis) {
  const base = rows.filter(r => visible(r, true));
  const n = s => base.filter(r => r.ev.sched === s).length;
  const nLate = base.filter(r => r.ev.vsSales === 'late').length;
  const max = Math.max(1, ...MONTHS.map(m => vis.filter(r => salesCol(r) === m).length));
  const going = vis.filter(r => !r.on_hold && !r.handover_actual);
  const byStep = [...defs.map(d => [d.name, going.filter(r => r.ev.current?.key === d.key).length]), ['Step thêm riêng', going.filter(r => r.ev.current?.own).length],
    ['Chưa bắt đầu', going.filter(r => !r.ev.current).length]].filter(x => x[1]);
  const smax = Math.max(1, ...byStep.map(x => x[1]));
  const col = COLUMNS.find(c => c[0] === sort.k);
  const list = [...vis].sort((a, b) => { const x = col[2](a), y = col[2](b); return x < y ? -sort.dir : x > y ? sort.dir : byPriority(a, b); });
  return `<div class="ov">
  <div class="tiles">
    <button type="button" class="tile" data-tile="" aria-pressed="${!F.sched.value && !F.gap.value}"><b>${base.length}</b><span class="pill">Tổng sản phẩm</span></button>
    <button type="button" class="tile" data-vs="late" aria-pressed="${F.gap.value === 'late'}"><b class="bad">${nLate}</b><span class="pill">Trễ so với Sales</span></button>
    ${Object.keys(SCHED).map(s => `<button type="button" class="tile" data-tile="${s}" aria-pressed="${F.sched.value === s}"><b>${n(s)}</b>${pill(s)}</button>`).join('')}
  </div>
  <div class="panels">
    <section class="panel"><h2>PD&amp;D có theo kịp tháng Sales muốn bán?</h2><p>Mốc là ngày PD&amp;D handover, cộng ${LEAD_DAYS} ngày để lên kệ. Thanh: sản phẩm Sales muốn bán từng tháng. Cột cuối: số sản phẩm PD&amp;D kịp bán trong tháng đó.</p>
      <div class="hb three"><span></span><span class="hd">Sales muốn</span><span class="hd num">Sales</span><span class="hd num">PD&amp;D</span>${MONTHS.map(m => {
        const l = vis.filter(r => salesCol(r) === m);
        return `<span class="lb">${monthLabel(m)}</span>
        <span class="seg" style="width:${(l.length / max) * 100}%">${VS.map(([k, label, c]) => [k, label, c, l.filter(r => r.ev.vsSales === k)]).filter(x => x[3].length).map(([k, label, c, x]) =>
          `<button type="button" class="s-${c}" style="flex:${x.length}" data-vs="${k}" title="${esc(`${monthLabel(m)} · ${label} (${x.length})\n${x.map(r => r.product_name).join('\n')}`)}" aria-label="${esc(`${monthLabel(m)}: ${x.length} ${label}`)}">${x.length}</button>`).join('')}</span>
        <span class="num">${l.length}</span><span class="num"><b>${vis.filter(r => pddCol(r) === m).length}</b></span>`;
      }).join('')}</div>
      <div class="legend">${VS.map(([, l, c]) => `<span class="pill s-${c}"><i>${SCHED[c].icon}</i>${l}</span>`).join('')}</div></section>
    <section class="panel"><h2>Sản phẩm đang nằm ở step nào</h2><p>Không tính thẻ On Hold và thẻ đã handover.</p>
      <div class="hb">${byStep.map(([k, v]) => `<span class="lb">${esc(k)}</span><span class="one" style="width:${(v / smax) * 100}%" title="${esc(k)}: ${v}"></span><span class="num">${v}</span>`).join('') || '<span class="empty">Không có dữ liệu</span>'}</div></section>
  </div>
  <section class="panel" id="impact">${impactHTML()}</section>
  <div class="tw"><table><thead><tr>${COLUMNS.map(([k, l]) => `<th aria-sort="${sort.k === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${k}">${esc(l)}${sort.k === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead>
  <tbody>${list.map(r => `<tr data-id="${r.id}"><td class="n">${seqTag(r) || (r.sale_priority != null ? `P${r.sale_priority}` : '—')}</td><td class="n">${r.idea_code}</td><td><button type="button" class="nmb">${esc(r.product_name)}</button><div class="sub">${esc(r.product_line || '')}</div></td>
    <td class="n">${r.on_hold ? '—' : monthLabel(monthOf(r.target_launch))}</td>
    <td class="n">${dateLabel(r.ev.eta)}${r.handover_actual ? '<div class="sub">thực tế</div>' : ''}</td><td class="n">${dateLabel(r.ev.onShelf)}</td><td class="n">${gapText(r)}</td>
    <td class="n">${monthLabel(r.ev.feasible)}</td>
    <td>${esc(r.ev.current?.name || '—')}<div class="sub">${r.ev.done}/${r.ev.total} step xong</div><div class="prog"><b style="width:${pct(r.ev)}%"></b></div></td>
    <td class="n">${r.ev.project}</td><td>${pill(r.ev.sched)}<div class="why">${esc(r.ev.why)}</div></td></tr>`).join('') || `<tr><td colspan="${COLUMNS.length}" class="empty">Không có sản phẩm khớp bộ lọc</td></tr>`}</tbody></table></div></div>`;
}

/* ---------- first load ---------- */
$('main').addEventListener('click', e => { if (e.target.id === 'seedlogin') login(); });
$('main').addEventListener('change', async e => {
  if (e.target.id !== 'seed' || !e.target.files[0]) return;
  let data;
  try { data = JSON.parse(await e.target.files[0].text()); } catch { data = null; }
  if (!Array.isArray(data)) return toast('File này không phải dữ liệu NPD', true);
  if (await write(() => api.importRows(user, data))) toast(`Đã nạp ${rows.length} sản phẩm`);
});

/* ---------- moving cards ---------- */
let dragId = null;
async function moveTo(id, m) {
  const r = rows.find(x => x.id === id);
  if (!r || colOf(r) === m) return;
  await write(() => api.saveProject(user, id, movePatch(r, m)), `${r.product_name} → ${colName(m)}, ghi nhận team ${user.team}`);
}
M.addEventListener('dragstart', e => { const c = e.target.closest?.('.card'); if (!c || !user) return; dragId = +c.dataset.id; c.classList.add('dragging'); e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; });
M.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.over,.dragging').forEach(x => x.classList.remove('over', 'dragging')); });
M.addEventListener('dragover', e => {
  const c = e.target.closest('.colm'); if (!dragId) return;
  document.querySelectorAll('.over').forEach(x => x !== c && x.classList.remove('over'));
  if (c) { e.preventDefault(); c.classList.add('over'); }
});
M.addEventListener('drop', e => { const c = e.target.closest('.colm'); if (!c || !dragId) return; e.preventDefault(); const id = dragId; dragId = null; moveTo(id, c.dataset.m); });
M.addEventListener('click', e => {
  const t = e.target.closest('[data-tile],[data-vs],[data-sort],[data-team],[data-id]');
  if (!t) return;
  if ('tile' in t.dataset) { F.sched.value = t.dataset.tile; if (!t.dataset.tile) F.gap.value = ''; render(); }
  else if (t.dataset.vs) { F.gap.value = F.gap.value === t.dataset.vs ? '' : t.dataset.vs; render(); }
  else if (t.dataset.sort) { const k = t.dataset.sort; sort = { k, dir: sort.k === k ? -sort.dir : 1 }; render(); }
  else if ('team' in t.dataset) { impactTeam = t.dataset.team; $('impact').innerHTML = impactHTML(); }
  else openCard(+t.dataset.id);
});

M.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card')) { e.preventDefault(); openCard(+e.target.dataset.id); } });

/* ---------- card detail ---------- */
// The "Thông tin" table: [heading, [[key, label, type, width]], two column heads]. Width 2 takes a whole row.
const INFO = [
  ['Sản phẩm', [
    ['product_name', 'Product Name *', 'text', 2], ['product_line', 'Product Line', 'list'], ['activity_type', 'Activity Type', 'activity'],
    ['market', 'Market', 'list'], ['platform', 'Platform', 'list'], ['channel', 'Channel', 'list'], ['packaging_tier', 'Packaging Tier', 'list'],
    ['sku_qty', 'SKU Qty', 'int'], ['objective_group', 'Objective Group', 'list'], ['market_size', 'Market Size US YTD 2026', 'text', 2]]],
  ['Thời gian', [
    ['target_launch', 'Target Launch Date *', 'launch'], ['handover_target', 'Target Handover Date', 'date'],
    ['board_month', 'Tháng trên board', 'month'], ['handover_actual', 'Actual Handover Date', 'date'],
    ['actual_launch', 'Actual Launch Date', 'date'], ['pdd_start', 'PD&D Start Date', 'date'],
    ['sales_request_date', 'Sales Request Date', 'date'], ['risk_flag', 'PD&D báo rủi ro', 'check']], ['Sales', 'PD&D']],
  ['Phụ trách và ưu tiên', [
    ['sale_pic', 'Sale PIC', 'list'], ['pdd_pic', 'PD&D PIC', 'list'], ['sale_priority', 'Sale Priority', 'int'], ['impl_priority', 'Implementation Priority', 'int'],
    ['priority_seq', 'Chuỗi ưu tiên', 'text'], ['my_priority', "Anh Mỹ's Priority", 'text']]],
  ['Nội dung và comment', [
    ['sale_target', 'Sale Target', 'area', 2], ['proposed_solution', 'Proposed Solution', 'area', 2], ['pdd_comment', 'PD&D comment', 'area', 2],
    ['comments', 'Comments / Feedback', 'area', 2], ['my_comment', "Anh Mỹ's comment", 'area', 2]]],
  ['Link', [['ref_link', 'Ref Link', 'url', 2], ['ba_report', 'BA Report', 'url', 2], ['document_link', 'Document Link', 'url', 2], ['mail_title', 'Mail Title', 'text', 2]]],
];
const LABEL = { ...Object.fromEntries(INFO.flatMap(x => x[1]).map(f => [f[0], f[1].replace(' *', '')])), activity_source: 'Activity Type', on_hold: 'On Hold', archived: 'Đã xóa', image: 'Ảnh', status: 'trạng thái', due: 'deadline', note: 'note' };
const OG = ['NPD', 'PAD', 'MEX', 'PIM', 'PEX', 'PCO', 'PCS', 'PLM'];

function control(k, type, v, r) {
  const at = `data-k="${k}" ${user ? '' : 'disabled'}`;
  if (type === 'check') return `<span class="chk"><input type="checkbox" ${at} ${v ? 'checked' : ''}>Có rủi ro trễ</span>`;
  if (type === 'activity') return `<select ${at}><option value="">${user ? 'Chưa chọn' : ''}</option>${ACTIVITY.map(a => `<option${a === v ? ' selected' : ''}>${a}</option>`).join('')}</select>${!v && r.activity_source ? `<small>Trong Excel: ${esc(r.activity_source)}</small>` : ''}`;
  if (type === 'area') return `<textarea ${at} rows="1" maxlength="4000">${esc(v)}</textarea>`;
  if (type === 'month') return !r.id ? '<span class="chk">Theo Sales plan</span>' : `<select ${at} ${r.on_hold ? 'disabled' : ''}><option value="">Theo Sales plan</option>${MONTHS.map(m => `<option value="${m}-01"${m === monthOf(v) ? ' selected' : ''}>${monthLabel(m)}</option>`).join('')}</select>`;
  if (type === 'launch') return `<input type="date" ${at} value="${esc(v)}" min="${MONTHS[0]}-01" max="${lastDay(MONTHS.at(-1))}">`;
  const t = { int: 'type="number" min="0" step="1"', date: 'type="date"', url: `type="url"${user ? ' placeholder="https://"' : ''}` }[type] || `type="text" maxlength="200"${k === 'priority_seq' && user ? ' placeholder="[Mar] - 02"' : ''}`;
  const go = type === 'url' && /^https?:\/\//i.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">Mở link</a>` : '';
  const opts = type !== 'list' ? '' : `<datalist id="dl-${k}">${[...new Set([...(k === 'objective_group' ? OG : []), ...rows.map(x => x[k])])].filter(Boolean).sort().map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
  return `<input ${t} ${opts && `list="dl-${k}"`} ${at} value="${esc(v)}">${go}${opts}`;
}
const field = ([k, label, type, w], r) => `<label class="f${w ? ' w2' : ''}"><span class="k">${esc(label)}</span><span class="v">${control(k, type, r[k] ?? '', r)}</span></label>`;
const infoHTML = r => INFO.map(([h, list, heads]) => `<section class="tbl"><h3>${h}</h3><div class="g">${(heads || []).map(x => `<b class="gh">${esc(x)}</b>`).join('')}${list.map(f => field(f, r)).join('')}</div></section>`).join('');

function openCard(id, tab = 'steps') { open = { id, tab }; drawCard(); const d = $('card'); if (!d.open) d.showModal(); }
const cur = () => (open?.id ? rows.find(r => r.id === open.id) : null);

function headHTML(r) {
  const e = r.ev;
  return `${ph(r.id)}<div><h2 id="ctitle">${esc(r.product_name)}</h2>
    <div class="facts"><span>${r.idea_code}</span>${r.product_line ? `<span>${esc(r.product_line)}</span>` : ''}<span>Project status <b>${e.project}</b></span><span>Step <b>${esc(e.current?.name || '—')}</b></span><span>Market size <b>${esc(r.market_size || '—')}</b></span>${r.priority_seq ? `<span>Ưu tiên <b>${esc(r.priority_seq)}</b></span>` : ''}</div>
    <div class="facts"><span>PD&amp;D ${r.handover_actual ? 'đã handover' : 'handover'} <b>${dateLabel(e.eta)}</b></span>${r.on_hold ? '' : `<span>Lên kệ dự kiến <b>${dateLabel(e.onShelf)}</b></span><span>Kịp bán từ <b>${monthLabel(e.feasible)}</b></span><span>${vsText(r)}</span>`}</div>${movedText(r)}
    <div class="facts">${pill(e.sched)}<span>${esc(e.why)}</span></div></div>
    <button class="x" type="button" data-a="close" aria-label="Đóng">×</button>`;
}
function stepHTML(d, i, r) {
  const s = steps[r.id]?.[d.key] || {}, v = s.status || 'Not yet', dis = user ? '' : 'disabled';
  const late = r.ev.late.includes(d.key), handover = d.key === 'pd_handover', due = v === 'Cancel' ? '' : r.ev.due[d.key] || '';
  const reset = d.own ? '' : s.due && user && !handover ? '<button type="button" class="link" data-a="auto">Sửa tay, về tự động</button>' : s.due ? '<small>Sửa tay</small>' : '';
  const by = s.updated_by && s.updated_by !== 'Excel' ? `<small>${esc(s.updated_by)}, ${dateLabel(new Date(s.updated_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }))}</small>` : '';
  return `<div class="st${r.ev.current?.key === d.key ? ' cur' : ''}${late ? ' late' : ''}${v === 'Cancel' ? ' off' : ''}" data-step="${d.key}"><span class="no">${i + 1}</span>
    <span class="t"><span>${esc(d.name)}</span>${d.own ? '<small>Step thêm riêng</small>' : ''}${late ? '<small class="bad">Quá hạn</small>' : ''}${by}</span>
    <select data-s="status" data-v="${v}" aria-label="Trạng thái ${esc(d.name)}" ${dis}>${STEP_STATUS.map(x => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>
    <span class="due"><input type="date" data-s="due" value="${esc(due)}" aria-label="Deadline ${esc(d.name)}" ${handover || v === 'Cancel' || r.on_hold ? 'disabled' : dis}>${handover ? '<small>Theo ngày PD&amp;D handover</small>' : reset}</span>
    <input class="note" data-s="note" value="${esc(s.note || '')}" maxlength="2000" placeholder="${user ? 'Note' : ''}" aria-label="Note ${esc(d.name)}" ${dis}>${d.own && user ? '<button type="button" class="link drop" data-a="dropstep">Xóa step này</button>' : ''}</div>`;
}
const roBar = () => (user ? '' : '<div class="ro"><span>Bạn đang xem. Đăng nhập để chỉnh sửa.</span><button class="btn" type="button" data-a="login">Đăng nhập</button></div>');

const addHTML = () => (user ? `<form class="addst" id="addst"><b>Thêm step</b><input name="nm" maxlength="120" required placeholder="Tên step" aria-label="Tên step mới">
  <label>sau <select name="after">${defs.map(d => `<option value="${d.key}">${esc(d.name)}</option>`).join('')}</select></label><button class="btn ghost">Thêm</button></form>` : '');

function bodyHTML(r) {
  if (open.tab === 'steps') return `${roBar()}<div class="st hd"><span></span><span>Step</span><span>Trạng thái</span><span>Deadline</span><span>Note</span></div>${stepsOf(defs, steps[r.id]).map((d, i) => stepHTML(d, i, r)).join('')}${addHTML()}`;
  if (open.tab === 'log') return '<ul class="log" id="log"><li>Đang tải…</li></ul>';
  return roBar() + infoHTML(r);
}
function drawCard() {
  const d = $('card');
  if (!open.id) {
    d.innerHTML = `<div class="dh"><div class="ph" id="nph">Chưa có ảnh</div><div><h2 id="ctitle">Thêm sản phẩm</h2><div class="facts"><span>Idea code sẽ được đánh tự động khi lưu.</span></div>
      <label class="link" style="display:inline-block;margin-top:8px">Chọn ảnh<input type="file" accept="image/*" id="file" hidden></label></div><button class="x" type="button" data-a="close" aria-label="Đóng">×</button></div>
      <div class="db">${bodyHTML({ ...open.draft, ev: {} })}</div><div class="df"><button class="btn ghost" type="button" data-a="close">Hủy</button><button class="btn" type="button" data-a="create">Tạo thẻ</button></div>`;
    return;
  }
  const r = cur();
  if (!r) { d.close(); return; }
  d.innerHTML = `<div class="dh">${headHTML(r)}</div>
    <div class="dtabs" role="tablist">${[['steps', `Step (${r.ev.done}/${r.ev.total})`], ['info', 'Thông tin'], ['log', 'Lịch sử']].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${open.tab === k}">${l}</button>`).join('')}</div>
    <div class="db">${bodyHTML(r)}</div>
    ${user ? `<div class="df"><button class="link" type="button" data-a="archive" style="margin-right:auto">Xóa thẻ</button><label class="btn ghost" style="display:inline-flex;align-items:center">Đổi ảnh<input type="file" accept="image/*" id="file" hidden></label>
      <button class="btn ghost" type="button" data-a="hold">${r.on_hold ? 'Bỏ On Hold' : 'Chuyển On Hold'}</button></div>` : ''}`;
  if (open.tab === 'log') drawLog(r.id);
}
/** After a save or a remote change: update everything except the control being used. */
function refreshCard() {
  const r = cur(), d = $('card');
  if (!r) { d.close(); return; }
  const a = document.activeElement, box = a?.closest('[data-step]')?.dataset.step, key = a?.dataset?.s || a?.dataset?.k;
  // Half-typed text must survive: leave the form alone and only refresh the header
  if (a?.matches?.('.db input,.db textarea') && a.type !== 'checkbox' && a.value !== a.defaultValue) {
    d.querySelector('.dh').innerHTML = headHTML(r);
    return;
  }
  const top = d.querySelector('.db')?.scrollTop || 0;
  drawCard();
  d.querySelector('.db').scrollTop = top;
  if (key) d.querySelector(box ? `[data-step="${box}"] [data-s="${key}"]` : `[data-k="${key}"]`)?.focus({ preventScroll: true });
}
async function drawLog(id) {
  try {
    const l = await api.loadLog(id), box = $('log');
    if (!box || open?.id !== id) return;
    const show = (f, v) => (f === 'board_month' && !v ? 'theo Sales plan' : v == null || v === '' ? 'trống' : v === true ? 'có' : v === false ? 'không' : f === 'board_month' ? monthLabel(monthOf(v)) : /^\d{4}-\d\d-\d\d$/.test(v) ? dateLabel(v) : String(v).length > 160 ? `${String(v).slice(0, 160)}…` : v);
    box.innerHTML = l.map(x => `<li><b>${esc(x.actor)}</b> · ${esc(x.team)} <time>${new Date(x.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })}</time>${x.changes.map(c =>
      c.f === 'created' ? '<p>Tạo thẻ</p>' : c.f === 'image' ? '<p>Đổi ảnh</p>' : c.f === 'step_added' ? `<p>Thêm step: ${esc(c.to)}</p>` : c.f === 'step_removed' ? `<p>Xóa step: ${esc(c.from)}</p>`
        : `<p>${esc(c.step ? `${defs.find(d => d.key === c.step)?.name || c.name}, ${LABEL[c.f]}` : LABEL[c.f] || c.f)}: ${esc(show(c.f, c.from))} → ${esc(show(c.f, c.to))}</p>`).join('')}</li>`).join('') || '<li>Chưa có thay đổi nào.</li>';
  } catch (e) { if ($('log')) $('log').textContent = e.message; }
}

const readValue = el => (el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Math.round(+el.value)) : el.value.trim() || null);
const D = $('card');
D.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'file') return pickImage(el.files[0]);
  if (!user || !(el.dataset.k || el.dataset.s)) return;
  if (el.type === 'url' && el.value && !/^https?:\/\//i.test(el.value)) return toast('Link phải bắt đầu bằng https://', true);
  if (!el.checkValidity()) { if (!open.id) open.draft[el.dataset.k] = null; return toast(el.dataset.k === 'target_launch' ? 'Ngày launch phải từ 03/2027 đến 12/2027' : 'Giá trị chưa hợp lệ', true); }
  const v = readValue(el);
  if (!open.id) { open.draft[el.dataset.k] = v; return; }
  const id = open.id;
  let fn;
  if (el.dataset.s) {
    const step = el.closest('[data-step]').dataset.step;
    fn = () => api.saveStep(user, id, step, { [el.dataset.s]: v });
  } else {
    if (el.dataset.k === 'product_name' && !v) { el.value = cur().product_name; return toast('Tên sản phẩm không được để trống', true); }
    fn = () => api.saveProject(user, id, { [el.dataset.k]: v });
  }
  el.defaultValue = el.value;
  await write(fn, 'Đã lưu');
  if (open?.id === id) refreshCard();
});
D.addEventListener('click', async e => {
  const t = e.target.closest('[data-tab],[data-a]');
  if (!t) return;
  if (t.dataset.tab) { open.tab = t.dataset.tab; return drawCard(); }
  const a = t.dataset.a, r = cur();
  if (a === 'close') D.close();
  if (a === 'login') login();
  if (a === 'auto') {
    if (await write(() => api.saveStep(user, r.id, t.closest('[data-step]').dataset.step, { due: null }), 'Deadline đã về tự động') && open) refreshCard();
  }
  if (a === 'dropstep' && confirm('Xóa step này khỏi thẻ?')) {
    if (await write(() => api.dropStep(user, r.id, t.closest('[data-step]').dataset.step), 'Đã xóa step') && open) refreshCard();
  }
  if (a === 'hold') {
    if (r.on_hold && !r.target_launch) { open.tab = 'info'; drawCard(); return toast('Chọn Target Launch Date trước khi bỏ On Hold', true); }
    await write(() => api.saveProject(user, r.id, { on_hold: !r.on_hold }), r.on_hold ? `Đã đưa về ${monthLabel(monthOf(r.board_month || r.target_launch))}` : 'Đã chuyển sang On Hold');
    if (open) refreshCard();
  }
  if (a === 'archive' && confirm(`Xóa thẻ "${r.product_name}" khỏi board?`)) { if (await write(() => api.saveProject(user, r.id, { archived: true }), 'Đã xóa thẻ')) D.close(); }
  if (a === 'create') {
    if (!open.draft.product_name || !open.draft.target_launch) return toast('Điền Product Name và Target Launch Date trước', true);
    t.disabled = true;
    const id = await write(() => api.saveProject(user, null, open.draft));
    if (id) { openCard(id); toast(`Đã tạo thẻ ${cur().idea_code}`); } else t.disabled = false;
  }
});
D.addEventListener('submit', async e => {
  if (e.target.id !== 'addst') return;
  e.preventDefault();
  const f = new FormData(e.target), id = open.id;
  if (await write(() => api.addStep(user, id, f.get('nm'), f.get('after')), 'Đã thêm step') && open?.id === id) { document.activeElement?.blur(); e.target.reset(); refreshCard(); }
});
D.addEventListener('cancel', () => document.activeElement?.blur()); // Esc: save the field being edited
D.addEventListener('close', () => { open = null; });

async function pickImage(file) {
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 360 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const image = c.toDataURL('image/jpeg', 0.82);
    if (!open.id) { open.draft.image = image; $('nph').innerHTML = `<img src="${image}" alt="">`; return; }
    await write(() => api.saveProject(user, open.id, { image }), 'Đã đổi ảnh');
    if (open) refreshCard();
  } catch { toast('Không đọc được file ảnh này', true); }
}

/* ---------- toolbar ---------- */
Object.values(F).forEach(el => el.addEventListener('input', render));
$('fclear').onclick = () => { Object.values(F).forEach(el => { el.value = ''; }); render(); };
const newCard = () => { open = { id: null, tab: 'info', draft: {} }; drawCard(); $('card').showModal(); };
$('bnew').onclick = () => (user ? newCard() : login(newCard));
$('bcsv').onclick = () => {
  const head = ['Idea Code', 'Product Name', 'Product Line', 'Objective Group', 'Activity Type', 'Sale Target', 'Market', 'Platform', 'Channel', 'Sale Priority', 'Sale PIC', 'SKU Qty', 'PD&D PIC', 'Market Size', 'Ưu tiên', 'Target Launch Date', 'Tháng trên board', 'Người dời thẻ', 'Hạn để kịp Sales', 'PD&D Target Handover Date', 'PD&D Actual Handover Date', 'Lên kệ dự kiến', 'Lệch (ngày)', 'Kịp bán từ', 'Schedule Status', 'Lý do', 'Current Step', 'Project Status', 'Comments / Feedback', ...defs.map(d => d.name)];
  const data = rows.filter(r => visible(r)).sort(byPriority).map(r => [r.idea_code, r.product_name, r.product_line, r.objective_group, r.activity_type || r.activity_source, r.sale_target, r.market, r.platform, r.channel, r.sale_priority, r.sale_pic, r.sku_qty, r.pdd_pic,
    r.market_size, r.priority_seq, r.target_launch, colName(colOf(r)), r.on_hold || moved(r) ? r.moved_by : '', r.ev.required, r.handover_target, r.handover_actual, r.ev.onShelf, r.ev.gap, r.ev.feasible, SCHED[r.ev.sched].label, r.ev.why, r.ev.current?.name, r.ev.project, r.comments, ...defs.map(d => steps[r.id]?.[d.key]?.status || 'Not yet')]);
  const cell = v => { // a leading = + - @ would run as a formula in Excel
    let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const url = URL.createObjectURL(new Blob(['\ufeff' + [head, ...data].map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: `npd-2027-${todayVN()}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
/* ---------- update from the Excel file ---------- */
const X = $('xl');
let sheets = null;
const SHEETS = ['NPD Plan 2027', 'NPD Plan 2026', 'Meeting Notes', 'Step-In-Progess'];
function excelDialog(body) { X.innerHTML = `<div class="lf"><h2 id="xtitle">Cập nhật từ Excel</h2>${body}</div>`; if (!X.open) X.showModal(); }
const excelStart = () => excelDialog(`<p>Chọn file Master Project File (.xlsx). Dash chỉ nhận những ô đã đổi trong Excel từ lần cập nhật trước, nên phần các team sửa trên dash vẫn giữ nguyên.</p>
  <div class="acts"><button class="btn ghost" type="button" data-x="close">Hủy</button><label class="btn filebtn">Chọn file<input type="file" id="xfile" accept=".xlsx" hidden></label></div>`);
$('bxl').onclick = () => (user ? excelStart() : login(excelStart));
const stepName = k => defs.find(d => d.key === k)?.name || k;
X.addEventListener('change', async e => {
  if (e.target.id !== 'xfile' || !e.target.files[0]) return;
  const file = e.target.files[0];
  excelDialog('<p>Đang đọc file…</p>');
  try {
    sheets = await readXlsx(await file.arrayBuffer(), SHEETS);
    if (!sheets.length) throw new Error('File không có tab NPD Plan 2027');
    const d = await api.syncExcel(user, sheets, true), n = d.created.length + d.updated.length;
    const li = l => `<ul>${l.map(x => `<li>${x}</li>`).join('')}</ul>`;
    excelDialog(`${n ? '' : '<p>Không có gì mới so với lần cập nhật trước.</p>'}<div class="xres">
      ${d.created.length ? `<h3>Thẻ mới (${d.created.length})</h3>${li(d.created.map(esc))}` : ''}
      ${d.updated.length ? `<h3>Thẻ thay đổi (${d.updated.length})</h3>${li(d.updated.map(u => `${esc(u.name)}<small>${u.fields.map(f => esc(f.startsWith('step:') ? stepName(f.slice(5)) : LABEL[f] || f)).join(', ')}</small>`))}` : ''}
      ${d.warnings.length ? `<h3>Cần xem lại (${d.warnings.length})</h3>${li(d.warnings.map(esc))}` : ''}</div>
      <div class="acts"><button class="btn ghost" type="button" data-x="close">${n ? 'Hủy' : 'Đóng'}</button>${n ? '<button class="btn" type="button" data-x="apply">Cập nhật dash</button>' : ''}</div>`);
  } catch (err) { excelDialog(`<p class="bad">${esc(err.message)}</p><div class="acts"><button class="btn ghost" type="button" data-x="close">Đóng</button></div>`); }
});
X.addEventListener('click', async e => {
  const a = e.target.closest('[data-x]')?.dataset.x;
  if (a === 'close') X.close();
  if (a === 'apply') {
    e.target.disabled = true;
    const d = await write(() => api.syncExcel(user, sheets));
    if (d) { X.close(); toast(`Đã cập nhật ${d.updated.length} thẻ, thêm ${d.created.length} thẻ`); } else e.target.disabled = false;
  }
});
addEventListener('hashchange', render);

/* ---------- start ---------- */
renderWho();
(async () => {
  try { await refresh(); } catch (e) { M.innerHTML = `<p class="msg">${esc(e.message)}</p>`; return; }
  setInterval(poll, 15000);
  document.addEventListener('visibilitychange', poll);
})();
