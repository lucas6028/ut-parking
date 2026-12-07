import './visitor.css';
import { ROUTE_STEPS, ENTRANCE } from './route.js';
import {
  normalizePlate, validatePlate, validatePhone, normalizePhone, formatPhone, maskPhone,
  rocDate, deadlineFor, demoEventDate, validateTimes,
} from './rules.js';

/* ---------------------------------------------------------------- state & storage */
const KEY = 'utp-visitor-demo-v1';
const STAGES = [
  { status: 'submitted', title: '訪客送出登記' },
  { status: 'unit_sent', title: '主辦單位承辦人彙整送出（官方表單「申請人」）' },
  { status: 'approved', title: '申請單位主管核准' },
  { status: 'registered', title: '總務處事務組車牌系統建檔' },
];
const RANK = { submitted: 1, unit_sent: 2, approved: 3, registered: 4 };
const PILL = {
  submitted: { text: '待主辦單位彙整', cls: 'pill-warn' },
  unit_sent: { text: '待單位主管核准', cls: 'pill-warn' },
  approved: { text: '待事務組建檔', cls: 'pill-warn' },
  registered: { text: '已建檔・活動當天可直接駛入', cls: 'pill-ok' },
  returned: { text: '已退回・請修改', cls: 'pill-err' },
};
const RETURN_REASON = '主辦單位查核：車號與行照不符，請確認後重新送出。';

const defaultState = () => ({
  status: 'draft',
  form: { plate: '', plate2: '', name: '', phone: '', enter: '08:30', leave: '17:30', agree: false },
  history: [],
  returnedReason: '',
});

let memStore = null; // fallback when browser storage is unavailable
function loadState() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
  if (!raw) raw = memStore;
  if (raw) {
    try {
      const s = JSON.parse(raw);
      const d = defaultState();
      if (s && typeof s === 'object' && (s.status === 'draft' || PILL[s.status])) {
        return { ...d, ...s, form: { ...d.form, ...(s.form || {}) }, history: Array.isArray(s.history) ? s.history : [] };
      }
    } catch (e) { /* ignore corrupt data */ }
  }
  return defaultState();
}
function saveState() {
  const raw = JSON.stringify(state);
  memStore = raw;
  try { localStorage.setItem(KEY, raw); } catch (e) { /* in-memory copy is kept */ }
}
function wipeState() {
  memStore = null;
  try { localStorage.removeItem(KEY); } catch (e) { /* nothing stored */ }
}

let state = loadState();
let editing = false;

/* ---------------------------------------------------------------- helpers */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (n) => String(n).padStart(2, '0');
function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function log(status, note) {
  state.history.push({ status, at: new Date().toISOString(), note });
}

const eventDate = demoEventDate(new Date());
const deadline = deadlineFor(eventDate);
$('eventDateText').textContent = rocDate(eventDate);
$('timeDateText').textContent = rocDate(eventDate);
$('deadlineText').textContent = `${rocDate(deadline)}（活動 2 日前，扣除例假日）`;

/* ---------------------------------------------------------------- form */
const FIELDS = {
  plate: { label: '車號' },
  plate2: { label: '再次輸入車號' },
  name: { label: '姓名' },
  phone: { label: '手機' },
  enter: { label: '預計進入時間' },
  leave: { label: '預計離開時間' },
  agree: { label: '注意事項' },
};
const form = $('vehicleForm');

function readForm() {
  return {
    plate: $('plate').value, plate2: $('plate2').value, name: $('name').value, phone: $('phone').value,
    enter: $('enter').value, leave: $('leave').value, agree: $('agree').checked,
  };
}
function writeForm(v) {
  $('plate').value = v.plate; $('plate2').value = v.plate2; $('name').value = v.name; $('phone').value = v.phone;
  $('enter').value = v.enter; $('leave').value = v.leave; $('agree').checked = !!v.agree;
  updatePlatePreview();
}

function fieldError(id) {
  switch (id) {
    case 'plate': return validatePlate(normalizePlate($('plate').value));
    case 'plate2': {
      const v = normalizePlate($('plate2').value);
      if (!v) return '請再次輸入車號。';
      return v === normalizePlate($('plate').value) ? null : '兩次輸入的車號不一致，請對照行照。';
    }
    case 'name': return $('name').value.trim() ? null : '請輸入姓名。';
    case 'phone': return validatePhone($('phone').value);
    case 'enter': case 'leave': {
      const e = validateTimes($('enter').value, $('leave').value);
      if (!e) return null;
      const missingEnter = !$('enter').value;
      if (id === 'enter') return missingEnter ? e : null;
      return missingEnter ? null : e;
    }
    case 'agree': return $('agree').checked ? null : '請勾選已了解注意事項。';
    default: return null;
  }
}
function showError(id, msg) {
  const p = $(`${id}Err`); const input = $(id);
  if (msg) {
    p.textContent = msg; p.hidden = false; input.setAttribute('aria-invalid', 'true');
  } else {
    p.textContent = ''; p.hidden = true; input.removeAttribute('aria-invalid');
  }
}
function validateField(id) { const m = fieldError(id); showError(id, m); return m; }

function normalizeField(id) {
  const el = $(id);
  const n = normalizePlate(el.value);
  if (n !== el.value) el.value = n;
  updatePlatePreview();
}

function updatePlatePreview() {
  const n = normalizePlate($('plate').value);
  const box = $('platePreview');
  box.classList.toggle('is-empty', !n);
  $('platePreviewText').textContent = n || 'ABC-1234';
  $('plateTag').hidden = !!n;
}

for (const id of ['plate', 'plate2']) {
  const el = $(id);
  el.addEventListener('compositionend', () => normalizeField(id));
  el.addEventListener('blur', () => { normalizeField(id); validateField(id); if (id === 'plate' && $('plate2').value) validateField('plate2'); });
  el.addEventListener('input', (e) => {
    if (id === 'plate') updatePlatePreview();
    if (e.isComposing) return;
    if (el.getAttribute('aria-invalid') === 'true') validateField(id);
  });
}
$('phone').addEventListener('blur', () => {
  const d = normalizePhone($('phone').value);
  if (d.length === 10) $('phone').value = formatPhone(d);
  validateField('phone');
});
for (const id of ['name', 'phone']) {
  $(id).addEventListener('input', () => { if ($(id).getAttribute('aria-invalid') === 'true') validateField(id); });
}
for (const id of ['enter', 'leave']) {
  $(id).addEventListener('blur', () => { validateField('enter'); validateField('leave'); });
  $(id).addEventListener('input', () => { if ($('enter').getAttribute('aria-invalid') === 'true' || $('leave').getAttribute('aria-invalid') === 'true') { validateField('enter'); validateField('leave'); } });
}
$('agree').addEventListener('change', () => validateField('agree'));

// keep an unsent draft while the form is the active view
form.addEventListener('input', () => {
  if (!editing && (state.status === 'draft' || state.status === 'returned')) {
    state.form = readForm(); saveState(); renderGuide();
  } else if (state.status === 'draft') {
    renderGuide();
  }
});

function submitForm(e) {
  e.preventDefault();
  for (const id of ['plate', 'plate2']) normalizeField(id);
  const errs = [];
  for (const id of Object.keys(FIELDS)) {
    const m = validateField(id);
    if (m) errs.push({ id, label: FIELDS[id].label, msg: m });
  }
  const sum = $('errSummary');
  if (errs.length) {
    sum.innerHTML = `<p>有 ${errs.length} 項資料需要修正：</p><ul>${errs.map((x) => `<li><a href="#${x.id}" data-field="${x.id}">${esc(x.label)}：${esc(x.msg)}</a></li>`).join('')}</ul>`;
    sum.hidden = false;
    sum.focus();
    return;
  }
  sum.hidden = true; sum.innerHTML = '';
  const wasSubmitted = editing || state.status === 'returned';
  state.form = readForm();
  state.form.phone = formatPhone(state.form.phone);
  state.status = 'submitted';
  state.returnedReason = '';
  log('submitted', wasSubmitted ? '資料已修改並重新送出' : '訪客送出登記');
  editing = false;
  saveState();
  renderAll();
  const h = $('progressTitle'); h.tabIndex = -1; h.focus(); h.scrollIntoView({ block: 'start' });
}
form.addEventListener('submit', submitForm);
$('errSummary').addEventListener('click', (e) => {
  const a = e.target.closest('a[data-field]');
  if (!a) return;
  e.preventDefault();
  const el = $(a.dataset.field); el.focus(); el.scrollIntoView({ block: 'center' });
});

/* ---------------------------------------------------------------- progress */
function stageView() {
  const s = state.status;
  const lastSub = state.history.map((h) => h.status).lastIndexOf('submitted');
  const after = state.history.slice(Math.max(lastSub, 0));
  const timeOf = (st) => { const h = after.find((x) => x.status === st); return h ? fmtTime(h.at) : ''; };
  return STAGES.map((st, i) => {
    let state_;
    if (s === 'returned') state_ = i === 0 ? 'done' : i === 1 ? 'returned' : 'pending';
    else { const r = RANK[s] || 0; state_ = i + 1 <= r ? 'done' : i + 1 === r + 1 ? 'active' : 'pending'; }
    const t = state_ === 'returned' ? timeOf('returned') : timeOf(st.status);
    const label = { done: `完成${t ? `　${t}` : ''}`, active: '進行中', pending: '尚未開始', returned: `退回${t ? `　${t}` : ''}` }[state_];
    return { title: st.title, state: state_, label };
  });
}

function renderProgress() {
  const card = $('progressCard');
  const s = state.status;
  card.hidden = s === 'draft';
  if (s === 'draft') return;
  const pill = $('statusPill'); pill.textContent = PILL[s].text; pill.className = `pill ${PILL[s].cls}`;
  const f = state.form; const plate = normalizePlate(f.plate);
  $('summary').innerHTML =
    `<div class="plate" aria-label="車號 ${esc(plate)}"><span>${esc(plate)}</span></div>` +
    `<div class="meta"><span><span class="label">姓名　</span>${esc(f.name)}</span>` +
    `<span class="num"><span class="label">手機　</span>${esc(maskPhone(f.phone))}</span>` +
    `<span class="num"><span class="label">活動　</span>${esc(rocDate(eventDate))}　${esc(f.enter)}–${esc(f.leave)}</span></div>`;
  $('timeline').innerHTML = stageView().map((v) =>
    `<li data-state="${v.state}"><div><div class="t-title">${esc(v.title)}</div><div class="t-state">${esc(v.label)}</div></div></li>`).join('');
  const rb = $('returnedBox');
  rb.hidden = s !== 'returned';
  if (s === 'returned') rb.textContent = `退回原因：${state.returnedReason || RETURN_REASON}`;
  $('editWarn2').hidden = s !== 'registered';
  $('editBtn').hidden = s === 'returned' || editing;
  $('historyList').innerHTML = state.history.slice().reverse().map((h) => `<li>${esc(fmtTime(h.at))}　${esc(h.note)}</li>`).join('');
}

function renderForm() {
  const show = state.status === 'draft' || state.status === 'returned' || editing;
  $('formCard').hidden = !show;
  const rn = $('returnedNote');
  rn.hidden = state.status !== 'returned';
  if (state.status === 'returned') rn.textContent = `此登記被退回。${state.returnedReason || RETURN_REASON}請修改後重新送出。`;
  $('editWarn').hidden = !(editing && state.status === 'registered');
  $('cancelEditBtn').hidden = !editing;
  $('submitBtn').textContent = editing || state.status === 'returned' ? '重新送出登記' : '送出登記';
  $('formTitle').textContent = editing || state.status === 'returned' ? '修改車輛資料' : '填寫車輛資料';
}

function renderDemo() {
  const s = state.status;
  $('advanceBtn').disabled = !(s === 'submitted' || s === 'unit_sent' || s === 'approved');
  $('returnBtn').disabled = s === 'draft' || s === 'returned';
}

/* ---------------------------------------------------------------- guide */
const guideSteps = $('guideSteps');
guideSteps.innerHTML = ROUTE_STEPS.map((st) => `<li><div><div class="s-title">${esc(st.title)}</div><div class="s-detail">${esc(st.detail)}</div></div></li>`).join('');
$('entranceName').textContent = ENTRANCE.name;
$('entranceWhere').textContent = ENTRANCE.where;
$('sources').innerHTML = ENTRANCE.sources.map((x) => `<span>資料來源：${esc(x)}</span>`).join('');

function currentPlate() {
  if (state.status !== 'draft') return normalizePlate(state.form.plate);
  const n = normalizePlate($('plate').value);
  return validatePlate(n) ? '' : n;
}
function renderGuide() {
  const note = $('gateNote'); const s = state.status;
  note.classList.toggle('ok', s === 'registered');
  if (s === 'draft') note.textContent = '送出登記並完成建檔後，柵欄才會為你的車號開啟。';
  else if (s === 'registered') note.textContent = `${normalizePlate(state.form.plate)} 已建檔，柵欄會自動開啟。`;
  else note.textContent = `建檔完成前，柵欄不會為 ${normalizePlate(state.form.plate)} 開啟。目前：${PILL[s].text}。`;
}

function renderAll() {
  // a pending two-step confirmation belongs to the state it was opened in
  $('withdrawConfirm').hidden = true; $('clearConfirm').hidden = true;
  renderForm(); renderProgress(); renderDemo(); renderGuide();
}

/* ---------------------------------------------------------------- progress actions */
$('editBtn').addEventListener('click', () => {
  editing = true;
  writeForm(state.form);
  for (const id of Object.keys(FIELDS)) showError(id, null);
  renderAll();
  $('plate').focus(); $('formCard').scrollIntoView({ block: 'start' });
});
$('cancelEditBtn').addEventListener('click', () => {
  editing = false;
  writeForm(state.form);
  for (const id of Object.keys(FIELDS)) showError(id, null);
  $('errSummary').hidden = true;
  renderAll();
  $('editBtn').hidden || $('editBtn').focus();
});
$('withdrawBtn').addEventListener('click', () => { $('withdrawConfirm').hidden = false; $('withdrawYes').focus(); });
$('withdrawNo').addEventListener('click', () => { $('withdrawConfirm').hidden = true; $('withdrawBtn').focus(); });
$('withdrawYes').addEventListener('click', () => {
  $('withdrawConfirm').hidden = true;
  state.status = 'draft'; state.returnedReason = '';
  log('draft', '訪客撤回登記');
  editing = false;
  saveState();
  writeForm(state.form);
  renderAll();
  $('plate').focus(); $('formCard').scrollIntoView({ block: 'start' });
});

/* ---------------------------------------------------------------- demo controls */
const NEXT = {
  submitted: ['unit_sent', '主辦單位承辦人已彙整並送出（模擬）'],
  unit_sent: ['approved', '申請單位主管已核准（模擬）'],
  approved: ['registered', '事務組已完成車牌系統建檔（模擬）'],
};
$('advanceBtn').addEventListener('click', () => {
  const n = NEXT[state.status]; if (!n) return;
  state.status = n[0]; log(n[0], n[1]); saveState(); renderAll();
});
$('returnBtn').addEventListener('click', () => {
  if (state.status === 'draft' || state.status === 'returned') return;
  state.status = 'returned'; state.returnedReason = RETURN_REASON;
  log('returned', `已退回：${RETURN_REASON}`);
  editing = false;
  writeForm(state.form);
  saveState(); renderAll();
});
$('clearBtn').addEventListener('click', () => { $('clearConfirm').hidden = false; $('clearYes').focus(); });
$('clearNo').addEventListener('click', () => { $('clearConfirm').hidden = true; $('clearBtn').focus(); });
$('clearYes').addEventListener('click', () => {
  $('clearConfirm').hidden = true; $('withdrawConfirm').hidden = true;
  wipeState();
  state = defaultState(); editing = false;
  writeForm(state.form);
  for (const id of Object.keys(FIELDS)) showError(id, null);
  $('errSummary').hidden = true;
  renderAll();
  $('clearBtn').focus();
});

/* ---------------------------------------------------------------- 3D preview dialog */
const dialog = $('previewDialog');
const stage = $('previewStage');
let preview = null;       // instance once created
let creating = null;      // in-flight promise
let opener = null;
let gateState = null;
let ended = false;
let speed = 1;
let viewMode = 'follow';
let activeStep = 0;
let shownWith = null;     // plate + registered flag the preview was last opened with

const ctlButtons = () => [$('playBtn'), $('speedBtn'), $('viewBtn'), ...$('previewSteps').querySelectorAll('button')];
function setControlsEnabled(on) { for (const b of ctlButtons()) b.disabled = !on; }

function renderPreviewSteps() {
  const ol = $('previewSteps');
  ol.innerHTML = ROUTE_STEPS.map((st, i) => `<li><button type="button" class="btn" data-i="${i}">${i + 1}. ${esc(st.title)}</button></li>`).join('');
  setActiveStep(activeStep);
}
function setActiveStep(i) {
  activeStep = i;
  for (const b of $('previewSteps').querySelectorAll('button')) {
    if (Number(b.dataset.i) === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  }
}
$('previewSteps').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]'); if (!b || !preview) return;
  const i = Number(b.dataset.i);
  ended = false;
  preview.seekStep(i); setActiveStep(i); syncPlayBtn();
});

function syncPlayBtn() {
  const b = $('playBtn');
  const playing = !!(preview && preview.playing);
  b.textContent = ended ? '重新播放' : playing ? '暫停' : '播放';
  b.setAttribute('aria-pressed', playing ? 'true' : 'false');
}

function renderGate() {
  const card = $('gateCard');
  card.textContent = '';
  const para = (t, cls) => { const p = document.createElement('p'); if (cls) p.className = cls; p.textContent = t; card.appendChild(p); return p; };
  if (ended) { para('已抵達停車場，請停放於停車格線內。'); return; }
  if (!gateState) return;
  const r = gateState;
  if (r.phase === 'reading') { para('車牌辨識中…'); return; }
  const plate = r.plate || '未填';
  if (r.open) { para(`辨識車牌 ${plate}：已建檔，柵欄開啟。`); return; }
  para(`辨識車牌 ${plate}：查無建檔資料，柵欄不會開啟。`);
  para(`目前狀態：${PILL[state.status].text}`, 'small');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = '以「已建檔」狀態繼續預覽';
  b.addEventListener('click', () => { if (preview) { preview.continueAsRegistered(); syncPlayBtn(); } });
  card.appendChild(b);
  para('僅預覽，不會改變申請狀態。', 'small');
}

function previewOptions() {
  return {
    plate: currentPlate(),
    registered: state.status === 'registered',
    quality: window.matchMedia('(max-width: 700px)').matches ? 'low' : 'high',
    onProgress: (t) => { $('previewLoading').textContent = t; },
    onStep: (i) => { setActiveStep(i); },
    onGate: (r) => { gateState = r; renderGate(); },
    onEnd: () => { ended = true; renderGate(); syncPlayBtn(); },
  };
}

function createPreview() {
  $('previewFail').hidden = true;
  $('previewLoading').textContent = '載入 3D 預覽中…';
  setControlsEnabled(false);
  creating = import('./preview.js')
    .then((m) => m.createArrivalPreview(stage, previewOptions()))
    .then((inst) => {
      preview = inst; creating = null;
      window.__visitorPreview = inst; // handle for checking the preview from the console
      $('previewLoading').textContent = '';
      setControlsEnabled(true);
      if (dialog.hidden) { inst.pause(); } else { inst.resize(); inst.play(); }
      syncPlayBtn();
    })
    .catch(() => {
      creating = null; preview = null;
      $('previewLoading').textContent = '';
      $('previewFail').hidden = false;
      setControlsEnabled(false);
    });
}

function openPreview() {
  // Safari does not focus a clicked button, so fall back to the open button itself
  opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : $('openPreviewBtn');
  dialog.hidden = false;
  $('page').inert = true;
  document.body.style.overflow = 'hidden';
  $('closePreviewBtn').focus();
  const key = `${currentPlate()}|${state.status === 'registered'}`;
  if (preview) {
    preview.setPlate(currentPlate());
    preview.setRegistered(state.status === 'registered');
    preview.resize();
    if (key !== shownWith) { // plate or registration changed since last time: replay from the start
      gateState = null; ended = false; renderGate();
      preview.seekStep(0); setActiveStep(0);
    }
    syncPlayBtn();
  } else if (!creating) {
    createPreview();
  }
  shownWith = key;
}
function closePreview() {
  if (preview) { try { preview.pause(); } catch (e) { /* ignore */ } syncPlayBtn(); }
  dialog.hidden = true;
  $('page').inert = false;
  document.body.style.overflow = '';
  if (opener && opener.focus) opener.focus();
}
$('openPreviewBtn').addEventListener('click', openPreview);
$('closePreviewBtn').addEventListener('click', closePreview);
document.addEventListener('keydown', (e) => {
  if (dialog.hidden) return;
  if (e.key === 'Escape') { e.preventDefault(); closePreview(); return; }
  if (e.key === 'Tab') {
    const f = [...dialog.querySelectorAll('button, [href], input, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0]; const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
window.addEventListener('resize', () => { if (preview && !dialog.hidden) preview.resize(); });

$('playBtn').addEventListener('click', () => {
  if (!preview) return;
  if (ended) { ended = false; renderGate(); preview.seekStep(0); setActiveStep(0); preview.play(); }
  else if (preview.playing) preview.pause();
  else preview.play();
  syncPlayBtn();
});
$('speedBtn').addEventListener('click', () => {
  speed = speed === 1 ? 2 : 1;
  $('speedBtn').textContent = `速度 ${speed}×`;
  if (preview) preview.setSpeed(speed);
});
$('viewBtn').addEventListener('click', () => {
  viewMode = viewMode === 'follow' ? 'overview' : 'follow';
  $('viewBtn').textContent = `視角 ${viewMode === 'follow' ? '跟車' : '俯瞰'}`;
  if (preview) preview.setView(viewMode);
});

/* ---------------------------------------------------------------- init */
writeForm(state.form);
renderPreviewSteps();
setControlsEnabled(false);
renderAll();
