import * as api from './api.js';
import {
  MONTHS, ACTIVITY, TEAMS, STEP_STATUS, SCHED, LEAD_DAYS,
  evaluate, monthOf, monthLabel, dateLabel, lastDay, requiredHandover, sellFrom,
} from './logic.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayVN = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const UKEY = 'npd-user';

let user = readUser(), defs = [], rows = [], steps = {}, images = new Map(), stamp = null;
let sort = { k: 'sched', dir: 1 }, open = null; // open = {id, tab} while a card is shown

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
  rows = data.projects.map(x => ({ ...x, ev: evaluate(x, steps[x.id] || {}, defs, today) }));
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
const F = { q: $('fq'), pl: $('fpl'), sched: $('fsched'), act: $('fact') };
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
  const now = $('main').firstElementChild;
  if (pos && now.className === pos[2]) { now.scrollLeft = pos[0]; now.scrollTop = pos[1]; }
}

const colOf = r => (r.on_hold || !MONTHS.includes(monthOf(r.target_launch)) ? 'hold' : monthOf(r.target_launch));

function cardHTML(r) {
  const e = r.ev;
  const note = ['risk', 'delayed', 'noeta'].includes(e.sched) ? `<div class="why">${esc(e.why)}</div>` : '';
  const was = r.on_hold && r.target_launch ? `<div class="why">Tháng launch trước khi hold: ${monthLabel(monthOf(r.target_launch))}</div>` : '';
  return `<div class="card" role="button" tabindex="0" draggable="${!!user}" data-id="${r.id}">
    <div class="chead">${ph(r.id)}<div><div class="nm">${esc(r.product_name)}</div>
      <div class="sub">${r.idea_code}${r.product_line ? ` · ${esc(r.product_line)}` : ''}</div></div></div>
    <div class="row">${pill(e.sched)}${r.sku_qty != null ? `<span>${r.sku_qty} SKU</span>` : ''}</div>${note}${was}
    <div class="row"><span class="step">${esc(e.current ? e.current.name : e.project)}</span><span>${e.done}/${e.total}</span></div>
    <div class="prog"><b style="width:${pct(e)}%"></b></div></div>`;
}

const emptyHTML = () => `<div class="msg"><h2>Chưa có sản phẩm nào</h2><p>Nạp file dữ liệu ban đầu (.json) hoặc bấm "Thêm sản phẩm".</p>${user ? '<label class="btn filebtn">Nạp dữ liệu<input type="file" id="seed" accept=".json,application/json" hidden></label>' : '<button class="btn" type="button" id="seedlogin">Đăng nhập để nạp dữ liệu</button>'}</div>`;

function boardHTML(vis) {
  const today = todayVN();
  return `<div class="board">${[...MONTHS, 'hold'].map(m => {
    const list = vis.filter(r => colOf(r) === m).sort((a, b) => a.ev.sched === b.ev.sched ? (a.sale_priority ?? 99) - (b.sale_priority ?? 99) : SCHED[a.ev.sched].rank - SCHED[b.ev.sched].rank);
    const sku = list.reduce((n, r) => n + (r.sku_qty || 0), 0);
    const due = m === 'hold' ? null : requiredHandover(sellFrom(m));
    return `<section class="colm${m === 'hold' ? ' holdc' : ''}" data-m="${m}" aria-label="${m === 'hold' ? 'On Hold' : monthLabel(m)}">
      <div class="mh"><h2>${m === 'hold' ? 'On Hold' : monthLabel(m)}<small>${list.length} SP · ${sku} SKU</small></h2>
      <p class="${due && due < today ? 'past' : ''}">${due ? `${due < today ? 'Đã qua hạn handover' : 'Hạn handover'} ${dateLabel(due)}` : 'Đang pending, chưa chốt lại tháng'}</p></div>
      <div class="cards">${list.map(cardHTML).join('') || `<div class="empty">${user ? 'Kéo thẻ vào đây' : 'Chưa có sản phẩm'}</div>`}</div></section>`;
  }).join('')}</div>`;
}

const ORDER = ['done', 'ok', 'noeta', 'risk', 'delayed'];
const COLUMNS = [
  ['idea_code', 'Idea code', r => r.idea_code],
  ['product_name', 'Sản phẩm', r => r.product_name.toLowerCase()],
  ['target_launch', 'Sales muốn bán', r => (r.on_hold ? '9' : r.target_launch || '9')],
  ['required', 'Hạn handover', r => (r.on_hold ? '9' : r.ev.required || '9')],
  ['eta', 'PD&D dự kiến', r => r.ev.eta || '9'],
  ['shelf', 'Lên kệ dự kiến', r => r.ev.onShelf || '9'],
  ['gap', 'Lệch', r => (r.on_hold ? -1e6 : r.ev.gap ?? -1e5)],
  ['feasible', 'Kịp bán từ', r => r.ev.feasible || '9'],
  ['step', 'Step hiện tại', r => r.ev.current?.pos ?? 0],
  ['project', 'Project status', r => r.ev.project],
  ['sched', 'Schedule status', r => SCHED[r.ev.sched].rank],
];
const gapText = r => {
  const g = r.ev.gap;
  return r.on_hold || g == null ? '—' : g > 0 ? `<span class="bad">Trễ ${g} ngày</span>` : g === 0 ? 'Vừa kịp' : `Sớm ${-g} ngày`;
};

function overviewHTML(vis) {
  const base = rows.filter(r => visible(r, true));
  const n = s => base.filter(r => r.ev.sched === s).length;
  const live = vis.filter(r => colOf(r) !== 'hold');
  const max = Math.max(1, ...MONTHS.map(m => live.filter(r => colOf(r) === m).length));
  const byStep = [...defs.map(d => [d.name, vis.filter(r => !r.on_hold && !r.handover_actual && r.ev.current?.key === d.key).length]),
    ['Chưa bắt đầu', vis.filter(r => !r.on_hold && !r.handover_actual && !r.ev.current).length]].filter(x => x[1]);
  const smax = Math.max(1, ...byStep.map(x => x[1]));
  const col = COLUMNS.find(c => c[0] === sort.k);
  const list = [...vis].sort((a, b) => { const x = col[2](a), y = col[2](b); return (x < y ? -1 : x > y ? 1 : (a.target_launch || '9') < (b.target_launch || '9') ? -1 : 1) * (x === y ? 1 : sort.dir); });
  return `<div class="ov">
  <div class="tiles">
    <button type="button" class="tile" data-tile="" aria-pressed="${!F.sched.value}"><b>${base.length}</b><span class="pill">Tổng sản phẩm</span></button>
    ${Object.keys(SCHED).map(s => `<button type="button" class="tile" data-tile="${s}" aria-pressed="${F.sched.value === s}"><b>${n(s)}</b>${pill(s)}</button>`).join('')}
  </div>
  <div class="panels">
    <section class="panel"><h2>PD&amp;D có theo kịp tháng Sales muốn bán?</h2><p>Số sản phẩm theo tháng launch. Muốn bán từ ngày 1 thì phải handover trước đó ${LEAD_DAYS} ngày.</p>
      <div class="hb">${MONTHS.map(m => {
        const l = live.filter(r => colOf(r) === m);
        return `<span class="lb">${monthLabel(m)} <small>hạn ${dateLabel(requiredHandover(sellFrom(m))).slice(0, 5)}</small></span>
        <span class="seg" style="width:${(l.length / max) * 100}%">${ORDER.map(s => [s, l.filter(r => r.ev.sched === s)]).filter(x => x[1].length).map(([s, x]) =>
          `<button type="button" class="s-${s}" style="flex:${x.length}" data-seg="${s}" title="${esc(`${monthLabel(m)} · ${SCHED[s].label} (${x.length})\n${x.map(r => r.product_name).join('\n')}`)}" aria-label="${esc(`${monthLabel(m)}: ${x.length} ${SCHED[s].label}`)}">${x.length}</button>`).join('')}</span>
        <span class="num">${l.length}</span>`;
      }).join('')}</div>
      <div class="legend">${ORDER.map(pill).join('')}</div></section>
    <section class="panel"><h2>Sản phẩm đang nằm ở step nào</h2><p>Không tính thẻ On Hold và thẻ đã handover.</p>
      <div class="hb">${byStep.map(([k, v]) => `<span class="lb">${esc(k)}</span><span class="one" style="width:${(v / smax) * 100}%" title="${esc(k)}: ${v}"></span><span class="num">${v}</span>`).join('') || '<span class="empty">Không có dữ liệu</span>'}</div></section>
  </div>
  <div class="tw"><table><thead><tr>${COLUMNS.map(([k, l]) => `<th aria-sort="${sort.k === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${k}">${esc(l)}${sort.k === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead>
  <tbody>${list.map(r => `<tr data-id="${r.id}"><td class="n">${r.idea_code}</td><td><button type="button" class="nmb">${esc(r.product_name)}</button><div class="sub">${esc(r.product_line || '')}</div></td>
    <td class="n">${r.on_hold ? '—' : monthLabel(monthOf(r.target_launch))}</td><td class="n">${r.on_hold ? '—' : dateLabel(r.ev.required)}</td>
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
  const patch = m === 'hold' ? { on_hold: true } : { on_hold: false, target_launch: `${m}-01` };
  await write(() => api.saveProject(user, id, patch), `${r.product_name} → ${m === 'hold' ? 'On Hold' : monthLabel(m)}`);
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
  const t = e.target.closest('[data-tile],[data-seg],[data-sort],[data-id]');
  if (!t) return;
  if ('tile' in t.dataset) { F.sched.value = t.dataset.tile; render(); }
  else if (t.dataset.seg) { F.sched.value = F.sched.value === t.dataset.seg ? '' : t.dataset.seg; render(); }
  else if (t.dataset.sort) { const k = t.dataset.sort; sort = { k, dir: sort.k === k ? -sort.dir : 1 }; render(); }
  else openCard(+t.dataset.id);
});

M.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card')) { e.preventDefault(); openCard(+e.target.dataset.id); } });

/* ---------- card detail ---------- */
// [key, label, type, width]; order follows the NPD Plan 2027 tab
const SALES = [
  ['product_name', 'Product Name *', 'text', 2], ['product_line', 'Product Line', 'list'], ['activity_type', 'Activity Type', 'activity'],
  ['target_launch', 'Target Launch Date *', 'launch'], ['actual_launch', 'Actual Launch Date', 'date'], ['sales_request_date', 'Sales Request Date', 'date'], ['sale_pic', 'Sale PIC', 'list'],
  ['market', 'Market', 'list'], ['platform', 'Platform', 'list'], ['channel', 'Channel', 'list'], ['packaging_tier', 'Packaging Tier', 'list'],
  ['sale_target', 'Sale Target', 'area', 2], ['sale_priority', 'Sale Priority', 'int'], ['ref_link', 'Ref Link', 'url'],
];
const PDD = [
  ['pdd_pic', 'PD&D PIC', 'list'], ['pdd_start', 'PD&D Start Date', 'date'], ['handover_target', 'PD&D Target Handover Date', 'date'], ['handover_actual', 'PD&D Actual Handover Date', 'date'],
  ['objective_group', 'Objective Group', 'list'], ['sku_qty', 'SKU Qty', 'int'], ['impl_priority', 'Implementation Priority', 'int'], ['risk_flag', 'PD&D báo rủi ro', 'check'],
  ['proposed_solution', 'Proposed Solution', 'area', 2], ['pdd_comment', 'PD&D comment', 'area', 2],
  ['comments', 'Comments / Feedback', 'area', 2], ['my_comment', "Anh Mỹ's comment", 'area', 2],
  ['my_priority', "Anh Mỹ's Priority", 'text'], ['ba_report', 'BA Report', 'url'], ['document_link', 'Document Link', 'url'], ['mail_title', 'Mail Title', 'text'],
];
const LABEL = { ...Object.fromEntries([...SALES, ...PDD].map(f => [f[0], f[1].replace(' *', '')])), on_hold: 'On Hold', archived: 'Đã xóa', image: 'Ảnh', status: 'trạng thái', due: 'deadline', note: 'note' };
const OG = ['NPD', 'PAD', 'MEX', 'PIM', 'PEX', 'PCO', 'PCS', 'PLM'];

function field([k, label, type, w], r) {
  const v = r[k] ?? '', dis = user ? '' : 'disabled', cls = `f${w ? ` w${w}` : ''}`;
  if (type === 'check') return `<div class="f"><span>${esc(label)}</span><label class="chk"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''} ${dis}>Có rủi ro trễ</label></div>`;
  if (type === 'activity') {
    const src = !v && r.activity_source ? `<small>Trong Excel: ${esc(r.activity_source)}</small>` : '';
    return `<label class="${cls}">${label}<select data-k="${k}" ${dis}><option value="">Chưa chọn</option>${ACTIVITY.map(a => `<option${a === v ? ' selected' : ''}>${a}</option>`).join('')}</select>${src}</label>`;
  }
  if (type === 'area') return `<label class="${cls}">${esc(label)}<textarea data-k="${k}" maxlength="4000" ${dis}>${esc(v)}</textarea></label>`;
  if (type === 'launch') return `<label class="${cls}">${label}<input type="date" data-k="${k}" value="${esc(v)}" min="${MONTHS[0]}-01" max="${lastDay(MONTHS.at(-1))}" ${dis}></label>`;
  const t = { int: 'type="number" min="0" step="1"', date: 'type="date"', url: 'type="url" placeholder="https://"' }[type] || 'type="text" maxlength="200"';
  const go = type === 'url' && /^https?:\/\//i.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">Mở link</a>` : '';
  const list = type === 'list' ? `list="dl-${k}"` : '';
  const opts = type !== 'list' ? '' : `<datalist id="dl-${k}">${[...new Set([...(k === 'objective_group' ? OG : []), ...rows.map(x => x[k])])].filter(Boolean).sort().map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
  return `<label class="${cls}">${esc(label)}<input ${t} ${list} data-k="${k}" value="${esc(v)}" ${dis}>${go}${opts}</label>`;
}

function openCard(id, tab = 'steps') { open = { id, tab }; drawCard(); const d = $('card'); if (!d.open) d.showModal(); }
const cur = () => (open?.id ? rows.find(r => r.id === open.id) : null);

function headHTML(r) {
  const e = r.ev;
  return `${ph(r.id)}<div><h2 id="ctitle">${esc(r.product_name)}</h2>
    <div class="facts"><span>${r.idea_code}</span>${r.product_line ? `<span>${esc(r.product_line)}</span>` : ''}<span>Project status <b>${e.project}</b></span><span>Step <b>${esc(e.current?.name || '—')}</b></span></div>
    <div class="facts">${r.on_hold ? '' : `<span>Sales muốn bán <b>${monthLabel(monthOf(r.target_launch))}</b></span><span>Hạn handover <b>${dateLabel(e.required)}</b></span>`}<span>PD&amp;D ${r.handover_actual ? 'đã handover' : 'dự kiến'} <b>${dateLabel(e.eta)}</b></span>${r.on_hold ? '' : `<span>Lên kệ dự kiến <b>${dateLabel(e.onShelf)}</b></span>`}</div>
    <div class="facts">${pill(e.sched)}<span>${esc(e.why)}</span></div></div>
    <button class="x" type="button" data-a="close" aria-label="Đóng">×</button>`;
}
function stepHTML(d, i, r) {
  const s = steps[r.id]?.[d.key] || {}, v = s.status || 'Not yet', dis = user ? '' : 'disabled';
  const late = r.ev.late.includes(d.key), handover = d.key === 'pd_handover', due = v === 'N/A' ? '' : r.ev.due[d.key] || '';
  const reset = s.due && user && !handover ? '<button type="button" class="link" data-a="auto">Sửa tay, về tự động</button>' : s.due ? '<small>Sửa tay</small>' : '';
  const by = s.updated_by && s.updated_by !== 'Excel' ? `<small>${esc(s.updated_by)}, ${dateLabel(new Date(s.updated_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }))}</small>` : '';
  return `<div class="st${r.ev.current?.key === d.key ? ' cur' : ''}${late ? ' late' : ''}" data-step="${d.key}"><span class="no">${i + 1}</span>
    <span class="t">${esc(d.name)}${late ? '<small class="bad">Quá hạn</small>' : ''}${by}</span>
    <select data-s="status" data-v="${v}" aria-label="Trạng thái ${esc(d.name)}" ${dis}>${STEP_STATUS.map(x => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>
    <span class="due"><input type="date" data-s="due" value="${esc(due)}" aria-label="Deadline ${esc(d.name)}" ${handover || v === 'N/A' || r.on_hold ? 'disabled' : dis}>${handover ? '<small>Theo ngày PD&amp;D handover</small>' : reset}</span>
    <input class="note" data-s="note" value="${esc(s.note || '')}" maxlength="2000" placeholder="${user ? 'Note' : ''}" aria-label="Note ${esc(d.name)}" ${dis}></div>`;
}
const roBar = () => (user ? '' : '<div class="ro"><span>Bạn đang xem. Đăng nhập để chỉnh sửa.</span><button class="btn" type="button" data-a="login">Đăng nhập</button></div>');

function bodyHTML(r) {
  if (open.tab === 'steps') return `${roBar()}<div class="st hd"><span></span><span>Step</span><span>Trạng thái</span><span>Deadline</span><span>Note</span></div>${defs.map((d, i) => stepHTML(d, i, r)).join('')}`;
  if (open.tab === 'log') return '<ul class="log" id="log"><li>Đang tải…</li></ul>';
  return `${roBar()}<fieldset><legend>Sales Requirements</legend>${SALES.map(f => field(f, r)).join('')}</fieldset>
    <fieldset><legend>PD&amp;D Implementation Plan</legend>${PDD.map(f => field(f, r)).join('')}</fieldset>`;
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
    const show = (f, v) => (v == null || v === '' ? 'trống' : v === true ? 'có' : v === false ? 'không' : /^\d{4}-\d\d-\d\d$/.test(v) ? dateLabel(v) : String(v).length > 160 ? `${String(v).slice(0, 160)}…` : v);
    box.innerHTML = l.map(x => `<li><b>${esc(x.actor)}</b> · ${esc(x.team)} <time>${new Date(x.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })}</time>${x.changes.map(c =>
      c.f === 'created' ? '<p>Tạo thẻ</p>' : c.f === 'image' ? '<p>Đổi ảnh</p>'
        : `<p>${esc(c.step ? `${defs.find(d => d.key === c.step)?.name}, ${LABEL[c.f]}` : LABEL[c.f] || c.f)}: ${esc(show(c.f, c.from))} → ${esc(show(c.f, c.to))}</p>`).join('')}</li>`).join('') || '<li>Chưa có thay đổi nào.</li>';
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
  if (a === 'hold') {
    if (r.on_hold && !r.target_launch) { open.tab = 'info'; drawCard(); return toast('Chọn Target Launch Date trước khi bỏ On Hold', true); }
    await write(() => api.saveProject(user, r.id, { on_hold: !r.on_hold }), r.on_hold ? `Đã đưa về ${monthLabel(monthOf(r.target_launch))}` : 'Đã chuyển sang On Hold');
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
  const head = ['Idea Code', 'Product Name', 'Product Line', 'Objective Group', 'Activity Type', 'Sale Target', 'Market', 'Platform', 'Channel', 'Sale Priority', 'Sale PIC', 'SKU Qty', 'PD&D PIC', 'Target Launch Date', 'Hạn handover', 'PD&D Target Handover Date', 'PD&D Actual Handover Date', 'Lên kệ dự kiến', 'Lệch (ngày)', 'Kịp bán từ', 'Schedule Status', 'Lý do', 'Current Step', 'Project Status', 'Comments / Feedback', ...defs.map(d => d.name)];
  const data = rows.filter(r => visible(r)).map(r => [r.idea_code, r.product_name, r.product_line, r.objective_group, r.activity_type || r.activity_source, r.sale_target, r.market, r.platform, r.channel, r.sale_priority, r.sale_pic, r.sku_qty, r.pdd_pic,
    r.target_launch, r.ev.required, r.handover_target, r.handover_actual, r.ev.onShelf, r.ev.gap, r.ev.feasible, SCHED[r.ev.sched].label, r.ev.why, r.ev.current?.name, r.ev.project, r.comments, ...defs.map(d => steps[r.id]?.[d.key]?.status || 'Not yet')]);
  const cell = v => { // a leading = + - @ would run as a formula in Excel
    let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const url = URL.createObjectURL(new Blob(['\ufeff' + [head, ...data].map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: `npd-2027-${todayVN()}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
addEventListener('hashchange', render);

/* ---------- start ---------- */
renderWho();
(async () => {
  try { await refresh(); } catch (e) { M.innerHTML = `<p class="msg">${esc(e.message)}</p>`; return; }
  setInterval(poll, 15000);
  document.addEventListener('visibilitychange', poll);
})();
