/* ============================================================================================
   Shared core of the temporary-parking site: dates and working days, field rules, the record
   store and the sign-in session. Every page loads this file, so the applicant pages and the
   reviewer's desk agree on what an application is and what state it is in.

   No server: records live in this browser's localStorage. Loaded with a plain <script> so the
   pages also work when opened straight from disk; Node can require() it for the unit tests.
   ============================================================================================ */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UTP = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  /* ---------- text and dates ---------- */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const roc = (d) => `${d.getFullYear() - 1911}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;            // the official form dates itself this way
  const stamp = (iso) => { const d = new Date(iso); return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  // weekday public holidays (incl. substitute days) from the DGPA office calendars for 2026 (115) and 2027 (116); add later years when published
  const HOLIDAYS = new Set([
    '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-27', '2026-04-03', '2026-04-06', '2026-05-01',
    '2026-06-19', '2026-09-25', '2026-09-28', '2026-10-09', '2026-10-26', '2026-12-25',
    '2027-01-01', '2027-02-04', '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', '2027-03-01', '2027-04-05', '2027-04-06', '2027-04-30',
    '2027-06-09', '2027-09-15', '2027-09-28', '2027-10-11', '2027-10-25', '2027-12-24', '2027-12-31',
  ]);
  const isWorkday = (d) => d.getDay() !== 0 && d.getDay() !== 6 && !HOLIDAYS.has(ymd(d));
  function addWorkdays(from, n) { const d = day0(from); while (n > 0) { d.setDate(d.getDate() + 1); if (isWorkday(d)) n--; } return d; }
  // "2 working days before the event": a request filed on a weekend or holiday counts from the next working day
  const filedOn = (at) => { const d = day0(new Date(at)); return isWorkday(d) ? d : addWorkdays(d, 1); };
  const LEAD = 2;
  const minDate = (at = new Date()) => ymd(addWorkdays(filedOn(at), LEAD));
  // working days from filing up to and including the event day
  function leadDays(createdAt, date) {
    const f = filedOn(createdAt), e = parseYmd(date);
    if (!(e > f)) return 0;
    let n = 0; for (const c = new Date(f); c < e;) { c.setDate(c.getDate() + 1); if (isWorkday(c)) n++; }
    return n;
  }
  const dateRange = (r) => r.date + (r.dateEnd && r.dateEnd !== r.date ? ' ～ ' + r.dateEnd : '');

  /* ---------- field rules (the official form's fields) ---------- */
  const normPlate = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const plateOK = (v) => { const p = normPlate(v); return p.length >= 5 && p.length <= 7 && /\d/.test(p); };
  const blankGuest = () => ({ plate: '', name: '', phone: '', from: '', to: '', overnight: false });
  const blankForm = () => ({ unit: '', applicant: '', email: '', campus: '', date: '', dateEnd: '', event: '', guests: [blankGuest()], agree: false });
  const CAMPUSES = ['博愛校區', '天母校區'];
  const shortDate = (s) => s.slice(5).replace('-', '/');
  // V[key](value, form, min): min is the earliest event date allowed, which depends on when the application was filed
  const V = {
    account: (v) => String(v).trim() ? '' : '請輸入帳號',
    password: (v) => v ? '' : '請輸入密碼',
    unit: (v) => v.trim() ? '' : '請填寫申請單位',
    applicant: (v) => v.trim() ? '' : '請填寫申請人姓名',
    email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? '' : '請填寫有效的 Email',
    campus: (v) => CAMPUSES.includes(v) ? '' : '請選擇停車校區',
    date: (v, form, min = minDate()) => !v ? '請選擇活動日期' : v < min ? `須於活動 ${LEAD} 個工作天前提出，最早可選 ${shortDate(min)}` : '',
    dateEnd: (v, form) => !v ? '' : form && form.date && v < form.date ? '結束日期不能早於開始日期' : '',
    event: (v) => v.trim() ? '' : '請填寫活動名稱',
  };
  const VG = {
    plate: (v) => plateOK(v) ? '' : '車號格式不符（例：ABC-1234）',
    name: (v) => v.trim() ? '' : '請填寫姓名',
    phone: (v) => { const s = v.replace(/[\s()-]/g, ''); return /^09\d{8}$/.test(s) || /^0[2-8]\d{7,8}$/.test(s) || /^\+\d{8,15}$/.test(s) ? '' : '請填寫聯絡電話：手機 09 開頭 10 碼、市話含區碼，或 + 國碼'; },
    from: (v) => v ? '' : '請填寫進入時間',
    to: (v, g) => !v ? '請填寫離開時間' : g.from && v <= g.from && !g.overnight ? '離開時間須晚於進入時間；隔天才離開請勾選下方選項' : '',
  };
  const FORM_KEYS = ['unit', 'applicant', 'email', 'campus', 'date', 'dateEnd', 'event'];
  const guestOK = (g) => Object.keys(VG).every((k) => !VG[k](g[k], g));
  const formOK = (form, min) => FORM_KEYS.every((k) => !V[k](form[k], form, min)) && form.guests.length > 0 && form.guests.every(guestOK);

  /* ---------- sign-off chain ---------- */
  const STAGES = ['申請人送出', '申請單位主管核章', '事務組車牌系統建檔'];
  const ROLES = {
    head: { name: '申請單位主管', short: '單位主管', stage: 1, ask: '核章並送事務組？', btn: '核章，送事務組', seal: '核章', did: '已核章，送事務組', todo: '待核章' },
    office: { name: '事務組承辦人', short: '事務組', stage: 2, ask: '完成車牌系統建檔？', btn: '完成車牌建檔', seal: '已建檔', did: '已完成車牌建檔', todo: '待建檔' },
  };
  function statusOf(rec) {
    if (rec.withdrawn) return { key: 'withdrawn', label: '已撤回', tone: 'muted' };
    if (rec.returned) return { key: 'returned', label: '已退回，待修改', tone: 'bad' };
    if (rec.stage >= STAGES.length) return { key: 'done', label: '已核准，車牌已建檔', tone: 'ok' };
    return rec.stage === 2 ? { key: 'office', label: '等待事務組建檔', tone: 'wait' } : { key: 'head', label: '等待單位主管核章', tone: 'wait' };
  }
  const open = (rec) => !rec.returned && !rec.withdrawn && rec.stage < STAGES.length;

  /* ---------- storage ---------- */
  const KEY = 'utp-site-v1', SESSION = 'utp-session-v1', PROFILE = 'utp-profile-v1';
  const OLD_RECORDS = 'utp-scroll-poc-v1', OLD_REVIEW = 'utp-review-poc-v1';       // keys used by the two proof-of-concept pages
  const ls = (() => { try { const s = root.localStorage; s.getItem(KEY); return s; } catch { return null; } })();
  const memory = {};                                                              // used when storage is blocked: this visit only
  const readJSON = (k, d) => { try { const raw = ls ? ls.getItem(k) : memory[k]; return raw == null ? d : (JSON.parse(raw) ?? d); } catch { return d; } };
  const writeJSON = (k, v) => { const raw = JSON.stringify(v); memory[k] = raw; try { if (ls) ls.setItem(k, raw); } catch { /* quota or private mode: kept in memory for this visit */ } };
  const validRec = (r) => r && typeof r.id === 'string' && Array.isArray(r.guests) && r.createdAt;

  function migrate() {                         // carry over what was saved by the proof-of-concept pages, once
    const old = readJSON(OLD_RECORDS, []), rev = readJSON(OLD_REVIEW, {}), over = (rev && rev.over) || {};
    const state = { records: [], seeds: {}, later: Array.isArray(rev && rev.later) ? rev.later : [], role: rev && rev.role };
    for (const r of Array.isArray(old) ? old : []) {
      if (!validRec(r)) continue;
      const o = over[r.id] || {};
      state.records.push({ ...r, stage: Number(o.stage ?? r.stage) || 1, returned: o.returned ?? r.returned ?? null, withdrawn: null, log: o.log || r.log || [] });
    }
    for (const id in over) if (/^UT-DEMO-/.test(id)) state.seeds[id] = over[id];
    return state;
  }
  function load() {
    let s = readJSON(KEY, null);
    if (!s || typeof s !== 'object') { s = migrate(); if (s.records.length || Object.keys(s.seeds).length) writeJSON(KEY, s); }
    return { records: Array.isArray(s.records) ? s.records.filter(validRec) : [], seeds: s.seeds && typeof s.seeds === 'object' ? s.seeds : {}, later: Array.isArray(s.later) ? s.later : [], role: ROLES[s.role] ? s.role : 'office' };
  }

  // Demo applications, dated relative to today so they always look current. Three wait for 事務組 (one clean, two with
  // something a reviewer should catch), two wait for a unit head.
  function seeds(now = new Date()) {
    const ago = (h) => new Date(now.getTime() - h * 36e5).toISOString();
    const headOK = (h) => [{ role: 'head', action: 'approve', at: ago(h), note: '', prev: 1, seed: true }];
    const on = (n) => ymd(addWorkdays(now, n));
    return [
      { id: 'UT-DEMO-101', unit: '體育學系', applicant: '示範申請人甲', email: 'demo-a@example.edu', campus: '天母校區', date: on(4), event: '系所評鑑訪視', createdAt: ago(50), stage: 2, log: headOK(30),
        guests: [{ plate: 'ABC-1234', name: '示範委員一', phone: '0900-000-001', from: '09:00', to: '12:30' }, { plate: 'XYZ-5678', name: '示範委員二', phone: '0900-000-002', from: '09:00', to: '12:30' }, { plate: 'TPE-0001', name: '示範委員三', phone: '0900-000-003', from: '08:40', to: '12:30' }] },
      { id: 'UT-DEMO-102', unit: '音樂學系', applicant: '示範申請人乙', email: 'demo-b@example.edu', campus: '博愛校區', date: on(3), event: '碩士班學位考試', createdAt: ago(28), stage: 2, log: headOK(20),
        guests: [{ plate: 'KLM-2468', name: '示範口試委員一', phone: '0900-000-004', from: '13:30', to: '17:00' }, { plate: 'AB-12', name: '示範口試委員二', phone: '0900-000-005', from: '13:30', to: '17:00' }, { plate: 'KLM-2468', name: '示範口試委員三', phone: '0900-000-006', from: '14:00', to: '13:00' }] },
      { id: 'UT-DEMO-103', unit: '教育學系', applicant: '示範申請人丙', email: 'demo-c@example.edu', campus: '博愛校區', date: on(1), event: '專題演講', createdAt: ago(0), stage: 2, log: headOK(0),
        guests: [{ plate: 'RST-1357', name: '示範講者', phone: '0900-000-007', from: '10:00', to: '12:00' }] },
      { id: 'UT-DEMO-104', unit: '學生事務處', applicant: '示範申請人丁', email: 'demo-d@example.edu', campus: '博愛校區', date: on(5), event: '校園徵才說明會', createdAt: ago(8), stage: 1, log: [],
        guests: [{ plate: 'DEF-3690', name: '示範廠商代表一', phone: '0900-000-008', from: '12:30', to: '16:30' }, { plate: 'GHJ-4812', name: '示範廠商代表二', phone: '0900-000-009', from: '12:30', to: '16:30' }] },
      { id: 'UT-DEMO-105', unit: '運動科學研究所', applicant: '示範申請人戊', email: 'demo-e@example.edu', campus: '天母校區', date: on(6), event: '國際研討會', createdAt: ago(3), stage: 1, log: [],
        guests: [{ plate: 'NPQ-7531', name: '示範與會學者', phone: '0900-000-010', from: '08:30', to: '17:30' }] },
    ].map((r) => ({ ...r, demo: true, dateEnd: '', returned: null, withdrawn: null }));
  }

  // next free "UT-<day>-NNN": starts after the day's numbers already used, then steps past any that are taken
  function nextId(used, day) {
    let seq = [...used].filter((x) => x.startsWith(`UT-${day}-`)).length + 1, id;
    do { id = `UT-${day}-${String(seq++).padStart(3, '0')}`; } while (used.has(id));
    return id;
  }

  const listeners = new Set();
  const changed = () => listeners.forEach((fn) => { try { fn(); } catch { /* one listener must not stop the others */ } });
  if (root.addEventListener) root.addEventListener('storage', (e) => { if (e.key === KEY || e.key === SESSION) changed(); });   // another tab

  const store = {
    /** Every application: the ones filed in this browser, then the demo ones. */
    all() {
      const s = load();
      const own = s.records.map((r) => ({ ...r, stage: Number(r.stage) || 1, returned: r.returned || null, withdrawn: r.withdrawn || null, log: r.log || [] }));
      return [...own, ...seeds().map((r) => ({ ...r, ...(s.seeds[r.id] || {}) }))];
    },
    get(id) { return store.all().find((r) => r.id === id) || null; },
    mine(user) { return user ? store.all().filter((r) => r.user === user) : []; },
    /** Applications matching an application number or a plate. */
    find(q, list = store.all()) {
      const t = String(q ?? '').trim().toUpperCase(), p = normPlate(t);
      if (!t) return [];
      return list.filter((r) => r.id.toUpperCase().includes(t) || (p.length >= 3 && r.guests.some((g) => normPlate(g.plate).includes(p))));
    },
    /** Every application that fits, newest first. `q`: all its words must appear among number, plates, unit, people and
        event; `date`: the event takes place that day. Empty conditions are ignored. */
    search({ q = '', date = '' } = {}, list = store.all()) {
      const words = String(q).toUpperCase().split(/\s+/).filter(Boolean);
      return list.filter((r) => {
        if (date && !(r.date <= date && date <= (r.dateEnd || r.date))) return false;
        const text = [r.id, r.unit, r.applicant, r.email, r.campus, r.event, ...r.guests.map((g) => g.name)].join('\n').toUpperCase(), plates = r.guests.map((g) => normPlate(g.plate));
        return words.every((w) => { const p = /^[A-Z0-9-]+$/.test(w) ? normPlate(w) : ''; return text.includes(w) || (p && plates.some((x) => x.includes(p))); });
      }).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
    },
    _patch(id, fn) {                             // demo applications keep only their changes; real ones are stored whole
      const s = load(), rec = store.get(id); if (!rec) return null;
      fn(rec);
      if (rec.demo) s.seeds[id] = { stage: rec.stage, returned: rec.returned, withdrawn: rec.withdrawn, log: rec.log };
      else { const i = s.records.findIndex((r) => r.id === id); if (i < 0) return null; s.records[i] = rec; }
      s.later = s.later.filter((x) => x !== id);
      writeJSON(KEY, s); changed();
      return rec;
    },
    _fields(form) {
      return { unit: form.unit.trim(), applicant: form.applicant.trim(), email: form.email.trim(), campus: form.campus, date: form.date, dateEnd: form.dateEnd || '', event: form.event.trim(),
        guests: form.guests.map((g) => ({ plate: g.plate.trim().toUpperCase(), name: g.name.trim(), phone: g.phone.trim(), from: g.from, to: g.to, overnight: !!g.overnight })) };
    },
    /** File a new application. Returns the stored record, or null when the form does not pass the rules. */
    submit(form, user, now = new Date()) {
      if (!formOK(form, minDate(now))) return null;
      const s = load(), id = nextId(new Set(s.records.map((r) => r.id)), ymd(now).replace(/-/g, ''));
      const at = now.toISOString();
      const rec = { id, user: user || null, createdAt: at, ...store._fields(form), stage: 1, returned: null, withdrawn: null, log: [{ role: 'applicant', action: 'submit', at, note: '', prev: 0 }] };
      s.records.unshift(rec); writeJSON(KEY, s); changed();
      return rec;
    },
    /** File a batch the reviewer read from a CSV (csv.read(...).ready). Each starts at the unit head's desk like any new
        application; a number that already exists is skipped, never overwritten. One write and one change for the batch. */
    importAll(ready, now = new Date()) {
      const s = load(), day = ymd(now).replace(/-/g, ''), at = now.toISOString(), taken = new Set(store.all().map((r) => r.id)), made = [];
      const used = new Set([...taken, ...ready.map((x) => x.id).filter(Boolean)]);       // numbers given by the file are kept free for their own applications
      for (const item of ready) {
        if (item.id && taken.has(item.id)) continue;
        const id = item.id || nextId(used, day), form = item.form;
        used.add(id); taken.add(id);
        item.id = id;                                                            // remembered on the plan, so filing the same plan twice cannot duplicate anything
        made.push({ id, user: form.user || null, imported: true, createdAt: at, ...store._fields(form), stage: 1, returned: null, withdrawn: null,
          log: [{ role: 'applicant', action: 'submit', at, note: '由審核端從 CSV 匯入', prev: 0 }] });
      }
      if (made.length) { s.records.unshift(...made); writeJSON(KEY, s); changed(); }       // in file order, so equal filing times keep the order of the sheet
      return made;
    },
    /** Send a returned application again after editing it. It starts the sign-off chain over. */
    resubmit(id, form, now = new Date()) {
      const cur = store.get(id);
      if (!cur || cur.demo || !cur.returned || cur.withdrawn || !formOK(form, minDate(cur.createdAt))) return null;
      return store._patch(id, (r) => {
        Object.assign(r, store._fields(form));
        r.log = [...r.log, { role: 'applicant', action: 'resubmit', at: now.toISOString(), note: '', prev: r.stage }];
        r.stage = 1; r.returned = null;
      });
    },
    /** The applicant takes an application back before it is finished. */
    withdraw(id, now = new Date()) {
      const cur = store.get(id);
      if (!cur || cur.demo || cur.withdrawn || cur.stage >= STAGES.length) return null;
      return store._patch(id, (r) => { r.log = [...r.log, { role: 'applicant', action: 'withdraw', at: now.toISOString(), note: '', prev: r.stage }]; r.withdrawn = now.toISOString(); });
    },

    /* ----- reviewer side ----- */
    queue(role) {                                // oldest first; ones set aside with "later" go to the bottom
      const s = load(), q = store.all().filter((r) => open(r) && r.stage === ROLES[role].stage).sort((a, b) => a.createdAt < b.createdAt ? -1 : 1);
      const later = (r) => s.later.indexOf(r.id);
      return [...q.filter((r) => later(r) < 0), ...q.filter((r) => later(r) >= 0).sort((a, b) => later(a) - later(b))];
    },
    lastBy(rec, role) { return [...rec.log].reverse().find((l) => l.role === role); },
    /** Log entries since the applicant last sent it: decisions from before a resubmission are history, not standing decisions. */
    live(rec) { return rec.log.slice(rec.log.map((l) => l.action).lastIndexOf('resubmit') + 1); },
    processed(role) {
      return store.all().filter((r) => store.live(r).some((l) => l.role === role && !l.seed)).sort((a, b) => store.lastBy(a, role).at < store.lastBy(b, role).at ? 1 : -1);
    },
    canUndo(rec, role) { const l = rec.log[rec.log.length - 1]; return !!l && l.role === role && !l.seed && !rec.withdrawn; },
    decide(id, role, action, note = '', now = new Date()) {
      const cur = store.get(id);
      if (!cur || !ROLES[role] || !open(cur) || cur.stage !== ROLES[role].stage || (action !== 'approve' && action !== 'return')) return null;
      if (action === 'return' && !String(note).trim()) return null;            // the applicant has to be told what to change
      return store._patch(id, (r) => {
        const at = now.toISOString();
        r.log = [...r.log, { role, action, at, note: String(note).trim(), prev: r.stage }];
        if (action === 'approve') r.stage += 1; else r.returned = { role, reason: String(note).trim(), at };
      });
    },
    undo(id, role) {
      const cur = store.get(id);
      if (!cur || !store.canUndo(cur, role)) return null;
      return store._patch(id, (r) => { const l = r.log[r.log.length - 1]; r.log = r.log.slice(0, -1); r.stage = l.prev; r.returned = null; });
    },
    setLater(id) { const s = load(); s.later = [...s.later.filter((x) => x !== id), id]; writeJSON(KEY, s); },
    role() { return load().role; },
    setRole(role) { if (!ROLES[role]) return; const s = load(); s.role = role; writeJSON(KEY, s); },
    resetDemo() { const s = load(); s.seeds = {}; s.later = []; writeJSON(KEY, s); changed(); },
    /** What a reviewer would otherwise check by eye. */
    checks(rec) {
      const out = [], g = rec.guests;
      const lead = leadDays(rec.createdAt, rec.date);
      out.push(lead >= LEAD ? { ok: true, text: `活動前 ${lead} 個工作天提出` } : { ok: false, key: 'date', text: `活動前僅 ${lead} 個工作天提出，規定為 ${LEAD} 個工作天前` });
      const badFmt = g.filter((x) => !plateOK(x.plate)).map((x) => x.plate);
      out.push(badFmt.length ? { ok: false, plates: badFmt, text: `車號格式無法辨識：${badFmt.join('、')}` } : { ok: true, text: `${g.length} 個車號格式皆可辨識` });
      const seen = new Set(), dup = new Set();
      for (const x of g) { const p = normPlate(x.plate); if (seen.has(p)) dup.add(x.plate); seen.add(p); }
      if (dup.size) out.push({ ok: false, plates: [...dup], text: `名單內車號重複：${[...dup].join('、')}` });
      const badTime = g.filter((x) => !x.from || !x.to || (x.to <= x.from && !x.overnight));
      out.push(badTime.length ? { ok: false, times: badTime.map((x) => g.indexOf(x)), text: `離開時間早於進入時間：${badTime.map((x) => x.name).join('、')}` } : { ok: true, text: '進出時間先後正確' });
      const clash = [];
      for (const o of store.all()) if (o.id !== rec.id && o.date === rec.date && !o.returned && !o.withdrawn) for (const x of g) if (o.guests.some((y) => normPlate(y.plate) === normPlate(x.plate))) clash.push([x.plate, o.id]);
      if (clash.length) out.push({ ok: false, plates: clash.map((c) => c[0]), text: `同一天已有其他申請使用相同車號：${clash.map((c) => `${c[0]}（${c[1]}）`).join('、')}` });
      return out;
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };

  /* ---------- session and remembered applicant details ---------- */
  const session = {
    user() { const s = readJSON(SESSION, null); return s && typeof s.user === 'string' && s.user ? s.user : null; },
    signIn(account) { const user = String(account ?? '').trim(); if (!user) return null; writeJSON(SESSION, { user, at: new Date().toISOString() }); changed(); return user; },
    signOut() { memory[SESSION] = 'null'; try { if (ls) ls.removeItem(SESSION); } catch { /* nothing to remove */ } changed(); },
  };
  const profile = {                              // so someone who files every week does not retype the unit and their own name
    get(user) { const all = readJSON(PROFILE, {}); return (user && all[user]) || null; },
    save(user, form) { if (!user) return; const all = readJSON(PROFILE, {}); all[user] = { unit: form.unit.trim(), applicant: form.applicant.trim(), email: form.email.trim() }; writeJSON(PROFILE, all); },
    fill(form, user) { const p = profile.get(user); if (p) for (const k of ['unit', 'applicant', 'email']) if (!form[k]) form[k] = p[k] || ''; return form; },
  };

  /* ---------- shared pieces of the pages ---------- */
  const REPO = 'https://github.com/lucas6028/ut-parking';
  const PAGES = [['index.html', '開車申請'], ['form.html', '快速表單'], ['status.html', '我的申請'], ['review.html', '審核端']];
  const ui = {
    /** The site header, the same on every page: mark and name, the four pages, the signed-in account. Anything a
        page already put inside <header id="topbar"> (the reviewer's role switch) stays, to the right of the links.
        `current` is the file name of this page. Safe to call again after signing in. */
    header(current) {
      const doc = root.document, bar = doc.getElementById('topbar'); if (!bar) return;
      bar.querySelectorAll('[data-gen]').forEach((el) => el.remove());
      const user = session.user();
      bar.insertAdjacentHTML('afterbegin', `<a class="brand" data-gen href="index.html" aria-label="臺北市立大學臨時停車申請">
          <img class="mark" src="assets/img/utaipei-emblem.png" alt="" width="30" height="34">
          <span class="wm"><b>臨時停車申請</b><small>臺北市立大學</small></span></a>
        <nav class="sitenav" data-gen aria-label="網站導覽"><ul id="navmenu">${PAGES.map(([href, name]) => `<li><a href="${href}"${href === current ? ' aria-current="page"' : ''}>${name}</a></li>`).join('')}
          ${user ? `<li class="acct"><span class="who" title="目前登入的帳號"><i aria-hidden="true">${esc(user.slice(0, 1).toUpperCase())}</i>${esc(user)}</span><button class="linkbtn" type="button" data-signout>登出</button></li>` : ''}
          <li class="gh"><a href="${REPO}" target="_blank" rel="noopener" aria-label="在 GitHub 查看原始碼（另開新視窗）" title="GitHub 原始碼"><svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg><span>GitHub 原始碼</span></a></li>
          <li class="disclaim">課程作品，非學校官方系統</li></ul></nav>`);
      bar.insertAdjacentHTML('beforeend', '<button class="navbtn" data-gen type="button" aria-label="選單" aria-expanded="false" aria-controls="navmenu"><span></span></button>');
      const btn = bar.querySelector('.navbtn');
      const set = (on) => { bar.classList.toggle('open', on); btn.setAttribute('aria-expanded', String(on)); };
      btn.addEventListener('click', () => set(!bar.classList.contains('open')));
      bar.querySelector('.sitenav').addEventListener('click', (e) => { if (e.target.closest('[data-signout]')) { session.signOut(); root.location.reload(); } });
      if (!bar.dataset.wired) {
        bar.dataset.wired = '1';
        bar.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bar.classList.contains('open')) { e.stopPropagation(); bar.classList.remove('open'); const b = bar.querySelector('.navbtn'); b.setAttribute('aria-expanded', 'false'); b.focus(); } });
        doc.addEventListener('click', (e) => { if (!bar.contains(e.target) && bar.classList.contains('open')) { bar.classList.remove('open'); bar.querySelector('.navbtn').setAttribute('aria-expanded', 'false'); } });
      }
    },
    tag(rec) { const s = statusOf(rec); return `<span class="tag ${s.tone}">${s.label}</span>`; },
    /** The three sign-off steps of one application, with where it stands. */
    chain(rec) {
      const stopped = rec.returned || rec.withdrawn;
      return `<ol class="chain">${STAGES.map((t, i) => {
        const cls = i < rec.stage ? 'done' : i === rec.stage ? (stopped ? 'stop' : 'now') : '';
        const word = i < rec.stage ? '已完成' : i === rec.stage ? (rec.withdrawn ? '已撤回' : rec.returned ? '已退回' : '處理中') : stopped ? '—' : '等待中';
        return `<li class="${cls}">${t}<em>${word}</em></li>`;
      }).join('')}</ol>`;
    },
    /** The full record of one application: who did what, when, and the reason or note they left. */
    log(rec) {
      const WHO = { applicant: '申請人', head: ROLES.head.short, office: ROLES.office.short };
      const DID = { submit: '送出申請', resubmit: '修改後重新送出', withdraw: '撤回申請', approve: { head: '核章，送事務組', office: '完成車牌系統建檔' }, return: '退回申請人' };
      const list = rec.log.some((l) => l.action === 'submit') ? rec.log : [{ role: 'applicant', action: 'submit', at: rec.createdAt, note: '' }, ...rec.log];      // demo and older records do not store the filing itself
      return `<ol class="log">${list.map((l) => {
        const what = typeof DID[l.action] === 'object' ? DID[l.action][l.role] : DID[l.action];
        return `<li><time>${stamp(l.at)}</time><span><strong>${WHO[l.role] || ''}</strong>　${what || ''}${l.note ? `<br><small>${l.action === 'return' ? '原因' : '備註'}：${esc(l.note)}</small>` : ''}</span></li>`;
      }).join('')}</ol>`;
    },
    /** One line saying what happens next, for the applicant. */
    nextLine(rec) {
      if (rec.withdrawn) return '<p class="note">這筆申請已由申請人撤回，不會再往下簽核。</p>';
      if (rec.returned) return `<p class="note bad"><strong>${esc((ROLES[rec.returned.role] || {}).short || '')}退回：</strong>${esc(rec.returned.reason)}</p>`;
      if (rec.stage >= STAGES.length) return '<p class="okline">已核准並完成建檔，活動當天車牌辨識系統會放行。</p>';
      return `<p class="note">目前在「${STAGES[rec.stage]}」。事務組完成車牌建檔後，辨識系統才會放行。</p>`;
    },
    /** Demo sign-in card. Calls done(user) once signed in. */
    signIn(el, done, opts = {}) {
      el.innerHTML = `
        <p class="eyebrow">登入</p>
        <h2>${esc(opts.title || '先登入再繼續')}</h2>
        <p class="note warn">展示用登入：任何帳號密碼皆可通過，資料不會送出。請勿輸入真實密碼。</p>
        <form novalidate>
          <label class="field"><span class="lab">帳號</span><input id="si-account" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="單位帳號或員工編號"><span class="err"></span></label>
          <label class="field"><span class="lab">密碼</span><input id="si-password" type="password" autocomplete="off"><span class="err"></span></label>
          <button class="btn" type="submit">登入</button>
        </form>`;
      const form = el.querySelector('form'), a = el.querySelector('#si-account'), p = el.querySelector('#si-password');
      const show = (input, msg) => { input.closest('.field').querySelector('.err').textContent = msg; input.setAttribute('aria-invalid', msg ? 'true' : 'false'); return msg; };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const ea = show(a, V.account(a.value)), ep = show(p, V.password(p.value));
        if (ea) return a.focus();
        if (ep) return p.focus();
        p.value = '';                              // the password is checked for presence only and never kept
        done(session.signIn(a.value));
      });
    },
  };

  /* ---------- date picker ----------
     Every <input type="date"> on the site becomes a field that opens our own month calendar: days that cannot be
     chosen are greyed out, public holidays are marked, and a multi-day event shows as a band. The input keeps its
     id, its yyyy-mm-dd value and its `input` events, so the pages read it exactly as before. An end-date field names
     its start-date field with data-from="<id>". */
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  const isYmd = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && ymd(parseYmd(s)) === s;
  const longDate = (s) => `${s.replace(/-/g, '/')}（${WEEK[parseYmd(s).getDay()]}）`;
  function datePicker(doc) {
    const native = Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value');
    const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>';
    const ARROW = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
    let pop = null, cur = null, view = null, at = '';          // the open calendar, its field, the month shown [y, m], the day holding focus

    const show = (el) => { const v = native.get.call(el), out = el.parentNode.querySelector('.datev'); if (!out) return; out.textContent = v ? longDate(v) : '選擇日期'; out.classList.toggle('empty', !v); };
    function enhance(el) {
      if (el.dataset.dp) return;
      el.dataset.dp = '1';
      const had = doc.activeElement === el, box = doc.createElement('span');
      box.className = 'datebox'; el.before(box); box.append(el);
      box.insertAdjacentHTML('beforeend', `<span class="datev" aria-hidden="true"></span>${ICON}`);
      el.type = 'text'; el.readOnly = true;                    // read-only text: no native picker and no on-screen keyboard
      el.setAttribute('role', 'combobox'); el.setAttribute('aria-haspopup', 'dialog'); el.setAttribute('aria-expanded', 'false');
      // pages also set .value from script; keep the text shown in step, and accept only real dates as type=date did
      Object.defineProperty(el, 'value', { configurable: true, get() { return native.get.call(this); }, set(v) { native.set.call(this, isYmd(String(v)) ? v : ''); show(this); } });
      el.value = native.get.call(el);
      if (had) el.focus({ preventScroll: true });
    }
    const scan = (node) => { if (node.nodeType !== 1) return; if (node.matches('input[type=date]')) enhance(node); else node.querySelectorAll('input[type=date]').forEach(enhance); };

    // the other end of a multi-day event, and the earliest day this field may take
    const span = (el) => {
      const from = el.dataset.from && doc.getElementById(el.dataset.from), to = !from && el.id && doc.querySelector(`input[data-from="${el.id}"]`);
      return from ? [from.value, el.value] : [el.value, to ? to.value : ''];
    };
    const floor = (el) => { const min = el.getAttribute('min') || '', start = el.dataset.from ? span(el)[0] : ''; return start > min ? start : min; };
    const set = (el, v) => { el.value = v; for (const type of ['input', 'change']) el.dispatchEvent(new root.Event(type, { bubbles: true })); };

    function draw() {
      const [y, m] = view, today = ymd(new Date()), lo = floor(cur), [a] = span(cur), sel = cur.value;
      const first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate();
      let cells = '';
      for (let i = 0; i < 42; i++) {               // whole weeks: the days of the neighbouring months that share a row are shown too, dimmed
        const n = i - first.getDay() + 1;
        if (n - i % 7 > days) { cells += '<i></i>'; continue; }
        const d = new Date(y, m, n), s = ymd(d), off = s < lo, hol = HOLIDAYS.has(s);
        const cls = ['dp-day', (n < 1 || n > days) && 'out', off && 'off', (d.getDay() === 0 || d.getDay() === 6) && 'we', hol && 'hol', s === today && 'today'].filter(Boolean).join(' ');
        const say = `${d.getMonth() + 1} 月 ${d.getDate()} 日 星期${WEEK[d.getDay()]}${hol ? '，國定假日' : ''}${s === today ? '，今天' : ''}${off ? '，不可選' : ''}`;
        cells += `<button type="button" class="${cls}" data-day="${s}" tabindex="${s === at ? 0 : -1}" aria-label="${say}"${s === sel ? ' aria-pressed="true"' : ''}${off ? ' aria-disabled="true"' : ''}>${d.getDate()}</button>`;
      }
      const quick = lo > today ? lo : today;
      const quickText = quick === today ? '今天' : cur.dataset.from && quick === a ? '同開始日' : `最早 ${shortDate(quick)}`;
      pop.innerHTML = `
        <header><strong aria-live="polite">${y} 年 ${m + 1} 月</strong>
          <button type="button" class="dp-nav" data-nav="-1" aria-label="上個月"${ymd(new Date(y, m, 0)) < lo ? ' disabled' : ''}>${ARROW('M15 6l-6 6 6 6')}</button>
          <button type="button" class="dp-nav" data-nav="1" aria-label="下個月">${ARROW('M9 6l6 6-6 6')}</button></header>
        <div class="dp-grid">${WEEK.map((w, i) => `<span${i % 6 ? '' : ' class="we"'} aria-hidden="true">${w}</span>`).join('')}${cells}</div>
        <footer><span class="dp-key">國定假日</span>
          ${sel ? '<button type="button" class="dp-act" data-pick="">清除</button>' : ''}<button type="button" class="dp-act" data-pick="${quick}">${quickText}</button></footer>`;
      shade();
    }
    // Fill in the chosen day and, for a multi-day event, the band from start to end. With `hover` it shows what
    // choosing that day would give, so the band follows the pointer or the arrow keys before anything is picked.
    function shade(hover) {
      let [a, b] = span(cur), sel = cur.value;
      if (hover && (cur.dataset.from ? a : b)) { sel = hover; if (cur.dataset.from) b = hover; else a = hover; }
      for (const btn of pop.querySelectorAll('[data-day]')) {
        const s = btn.dataset.day, on = !!a && !!b && a < b && s >= a && s <= b;
        btn.classList.toggle('sel', s === sel); btn.classList.toggle('from', on && s === a); btn.classList.toggle('to', on && s === b); btn.classList.toggle('in', on && s !== a && s !== b);
      }
    }
    function place() {
      if (!pop) return;
      const r = cur.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, vw = doc.documentElement.clientWidth, vh = root.innerHeight;
      const up = r.bottom + 6 + h > vh - 8 && r.top - 6 - h >= 8;          // above the field when there is no room below
      pop.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
      pop.style.top = (up ? r.top - 6 - h : r.bottom + 6) + 'px';
    }
    // show the month holding `day` and put keyboard focus on that day
    function go(day) {
      const d = parseYmd(day);
      at = day; view = [d.getFullYear(), d.getMonth()]; draw();
      pop.querySelector(`[data-day="${day}"]`).focus({ preventScroll: true });
    }
    function open(el) {
      close();
      if (el.disabled) return;
      const today = ymd(new Date()), lo = floor(el);
      cur = el;
      pop = doc.createElement('div'); pop.className = 'datepop'; pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', `選擇${(el.closest('.field')?.querySelector('.lab')?.firstChild?.textContent || '日期').trim()}`);
      doc.body.append(pop); el.setAttribute('aria-expanded', 'true');
      wire();
      go(el.value || (lo > today ? lo : today)); place();
    }
    function close(refocus) {
      if (!pop) return;
      const el = cur; pop.remove(); pop = cur = null;
      el.setAttribute('aria-expanded', 'false');
      if (refocus) el.focus({ preventScroll: true });
    }
    function wire() {
      pop.addEventListener('click', (e) => {
        e.stopPropagation();
        const b = e.target.closest('button'); if (!b || b.getAttribute('aria-disabled')) return;
        if (b.dataset.nav) {                       // same day of the neighbouring month, or its last day
          const [y, m] = view, n = Math.min(parseYmd(at).getDate(), new Date(y, m + +b.dataset.nav + 1, 0).getDate());
          at = ymd(new Date(y, m + +b.dataset.nav, n)); view = [parseYmd(at).getFullYear(), parseYmd(at).getMonth()]; draw();
          (pop.querySelector(`[data-nav="${b.dataset.nav}"]:not(:disabled)`) || pop.querySelector('[tabindex="0"]')).focus({ preventScroll: true });
        } else if (b.dataset.day || b.dataset.pick !== undefined) { const el = cur; set(el, b.dataset.day || b.dataset.pick); close(true); }
      });
      pop.addEventListener('keydown', (e) => {
        e.stopPropagation();                       // the pages' own shortcuts (Esc, Enter, digits) are not meant for the calendar
        if (e.key === 'Escape') { e.preventDefault(); return close(true); }
        if (e.key === 'Tab') {                     // Tab stays inside the calendar
          const stops = [...pop.querySelectorAll('button:not(:disabled):not([tabindex="-1"])')], i = stops.indexOf(doc.activeElement);
          e.preventDefault(); return stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus({ preventScroll: true });
        }
        if (!e.target.dataset.day) return;
        const d = parseYmd(at), dow = d.getDay(), month = (n) => { const t = new Date(d.getFullYear(), d.getMonth() + n, 1); t.setDate(Math.min(d.getDate(), new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate())); return t; };
        const to = { ArrowLeft: () => d.setDate(d.getDate() - 1), ArrowRight: () => d.setDate(d.getDate() + 1), ArrowUp: () => d.setDate(d.getDate() - 7), ArrowDown: () => d.setDate(d.getDate() + 7),
          Home: () => d.setDate(d.getDate() - dow), End: () => d.setDate(d.getDate() + 6 - dow), PageUp: () => d.setTime(month(e.shiftKey ? -12 : -1)), PageDown: () => d.setTime(month(e.shiftKey ? 12 : 1)) }[e.key];
        if (!to) return;
        e.preventDefault(); to(); go(ymd(d));
      });
      const preview = (e) => { const b = e.target.closest?.('[data-day]'); shade(b && !b.getAttribute('aria-disabled') ? b.dataset.day : ''); };
      pop.addEventListener('mouseover', preview); pop.addEventListener('focusin', preview); pop.addEventListener('mouseleave', () => pop && shade());
      pop.addEventListener('focusout', (e) => { if (pop && e.relatedTarget && e.relatedTarget !== cur && !pop.contains(e.relatedTarget)) close(); });
    }

    doc.addEventListener('click', (e) => { const el = e.target.closest?.('input[data-dp]'); if (el) { if (cur === el) close(true); else open(el); } });
    doc.addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target) && e.target.closest?.('.datebox') !== cur.parentNode) close(); }, true);
    doc.addEventListener('keydown', (e) => {       // on the field itself: Space or an arrow opens the calendar, Backspace empties it
      const el = e.target.closest?.('input[data-dp]'); if (!el || e.ctrlKey || e.metaKey || e.altKey && e.key !== 'ArrowDown') return;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); open(el); }
      else if ((e.key === 'Backspace' || e.key === 'Delete') && el.value && !el.disabled) { e.preventDefault(); set(el, ''); }
    }, true);
    root.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target)) place(); }, { capture: true, passive: true });
    root.addEventListener('resize', place);
    new root.MutationObserver((list) => { for (const mu of list) mu.addedNodes.forEach(scan); if (pop && !cur.isConnected) close(); }).observe(doc.documentElement, { childList: true, subtree: true });
    scan(doc.documentElement);
  }
  if (root.document && root.MutationObserver) datePicker(root.document);

  /* ---------- time picker ----------
     Every <input type="time"> becomes a field that opens a short list of times half an hour apart: one click picks.
     Typing digits on the field (1315) sets any minute. The input keeps its id, its HH:MM value and its `input` events.
     A leaving-time field names its entering-time field with data-from="<id>": its list then starts after that time
     and says how long each choice makes the stay. data-overnight="<id>" names the checkbox that says the car leaves
     the next day; while it is ticked the list is the whole day again. */
  const isHm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  function timePicker(doc) {
    const native = Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value');
    const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
    const STEP = 30, OPEN_AT = '08:00';                        // minutes between the times listed; where an empty field's list opens
    let pop = null, cur = null, typed = '', typedAt = 0, typedIn = null;      // the open list and its field; the digits typed so far, when, and in which field

    const show = (el) => { const v = native.get.call(el), out = el.parentNode.querySelector('.datev'); if (!out) return; out.textContent = v || '選擇時間'; out.classList.toggle('empty', !v); };
    function enhance(el) {
      if (el.dataset.tp) return;
      el.dataset.tp = '1';
      const had = doc.activeElement === el, box = doc.createElement('span');
      box.className = 'datebox'; el.before(box); box.append(el);
      box.insertAdjacentHTML('beforeend', `<span class="datev" aria-hidden="true"></span>${ICON}`);
      el.type = 'text'; el.readOnly = true;                    // read-only text: no native picker and no on-screen keyboard
      el.setAttribute('role', 'combobox'); el.setAttribute('aria-haspopup', 'listbox'); el.setAttribute('aria-expanded', 'false');
      // pages also set .value from script; keep the text shown in step, and accept only real times as type=time did
      Object.defineProperty(el, 'value', { configurable: true, get() { return native.get.call(this); }, set(v) { native.set.call(this, isHm(String(v)) ? v : ''); show(this); } });
      el.value = native.get.call(el);
      if (had) el.focus({ preventScroll: true });
    }
    const scan = (node) => { if (node.nodeType !== 1) return; if (node.matches('input[type=time]')) enhance(node); else node.querySelectorAll('input[type=time]').forEach(enhance); };

    const set = (el, v) => { el.value = v; for (const type of ['input', 'change']) el.dispatchEvent(new root.Event(type, { bubbles: true })); };
    // minutes into the day of the entering time a leaving-time field counts from; -1 when it has none to count from
    const start = (el) => {
      const from = el.dataset.from && doc.getElementById(el.dataset.from), late = el.dataset.overnight && doc.getElementById(el.dataset.overnight);
      const a = from && from.value && !(late && late.checked) ? +from.value.slice(0, 2) * 60 + +from.value.slice(3) : -1;
      return a - a % STEP + STEP < 1440 ? a : -1;              // nothing left to list after it: the whole day instead
    };
    function draw() {
      const a = start(cur), v = cur.value;
      let html = '';
      for (let n = a < 0 ? 0 : a - a % STEP + STEP; n < 1440; n += STEP) {
        const s = `${pad(Math.floor(n / 60))}:${pad(n % 60)}`, d = n - a;
        html += `<button type="button" class="tp-opt" role="option" data-t="${s}" tabindex="-1" aria-selected="${s === v}">${s}${a < 0 ? '' : `<small>${[d >= 60 && `${Math.floor(d / 60)} 小時`, d % 60 && `${d % 60} 分`].filter(Boolean).join(' ')}</small>`}</button>`;
      }
      pop.innerHTML = html;
      // the chosen time in the middle of the list; failing that, the next time listed, or the start of the working day, at the top
      const want = v || (a < 0 ? OPEN_AT : ''), at = [...pop.children].find((b) => b.dataset.t >= want) || pop.lastElementChild;
      pop.scrollTop = at.offsetTop - (at.dataset.t === v ? (pop.clientHeight - at.offsetHeight) / 2 : pop.firstElementChild.offsetTop);
      at.focus({ preventScroll: true });
    }
    function place() {
      if (!pop) return;
      pop.style.minWidth = cur.offsetWidth + 'px';
      const r = cur.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, vw = doc.documentElement.clientWidth, vh = root.innerHeight;
      const up = r.bottom + 6 + h > vh - 8 && r.top - 6 - h >= 8;          // above the field when there is no room below
      pop.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
      pop.style.top = (up ? r.top - 6 - h : r.bottom + 6) + 'px';
    }
    function open(el) {
      close();
      if (el.disabled) return;
      cur = el;
      pop = doc.createElement('div'); pop.className = 'datepop timepop'; pop.setAttribute('role', 'listbox');
      pop.setAttribute('aria-label', `選擇${(el.closest('.field')?.querySelector('.lab')?.firstChild?.textContent || '時間').trim()}`);
      doc.body.append(pop); el.setAttribute('aria-expanded', 'true');
      wire(); place(); draw(); place();                        // the width first, so the list is measured as it will be shown
    }
    function close(refocus) {
      if (!pop) return;
      const el = cur; pop.remove(); pop = cur = null;
      el.setAttribute('aria-expanded', 'false');
      if (refocus) el.focus({ preventScroll: true });
    }
    // One more typed digit. 1 3 1 5 gives 13:15; a first digit above 2 is the whole hour and a third above 5 the whole
    // minute, so 9 3 0 gives 09:30 and 1 3 7 gives 13:07. The minutes stay as they were until they are typed.
    function digit(el, d) {
      const now = Date.now(), s = (el !== typedIn || now - typedAt > 1500 || typed.length === 4 ? '' : typed) + d;
      if (s.length === 2 && +s > 23) return;
      typedAt = now; typedIn = el; typed = s.length === 1 && d > 2 || s.length === 3 && d > 5 ? s.slice(0, -1) + '0' + d : s;
      const m = typed.length < 3 ? +el.value.slice(3) : typed.length === 3 ? d * 10 : +typed.slice(2);
      set(el, `${pad(+typed.slice(0, 2))}:${pad(m)}`);
      if (pop && typed.length === 4) close(true); else if (pop) draw();
    }
    function wire() {
      pop.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('[data-t]'), el = cur; if (b) { set(el, b.dataset.t); close(true); } });
      pop.addEventListener('keydown', (e) => {
        e.stopPropagation();                       // the pages' own shortcuts (Esc, Enter, digits) are not meant for the list
        if (e.key === 'Escape') { e.preventDefault(); return close(true); }
        if (e.key === 'Tab') return close(true);   // back to the field, and on from there as Tab normally goes
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (/^\d$/.test(e.key)) { e.preventDefault(); return digit(cur, +e.key); }
        const all = [...pop.children], i = all.indexOf(e.target), last = all.length - 1;
        const j = { ArrowUp: i - 1, ArrowDown: i + 1, PageUp: i - 6, PageDown: i + 6, Home: 0, End: last }[e.key];
        if (i < 0 || j === undefined) return;
        e.preventDefault(); all[Math.max(0, Math.min(last, j))].focus();
      });
      pop.addEventListener('focusout', (e) => { if (pop && e.relatedTarget && e.relatedTarget !== cur && !pop.contains(e.relatedTarget)) close(); });
    }

    doc.addEventListener('click', (e) => { const el = e.target.closest?.('input[data-tp]'); if (el) { if (cur === el) close(true); else open(el); } });
    doc.addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target) && e.target.closest?.('.datebox') !== cur.parentNode) close(); }, true);
    doc.addEventListener('keydown', (e) => {       // on the field itself: Space or an arrow opens the list, digits type the time, Backspace empties it
      const el = e.target.closest?.('input[data-tp]'); if (!el || el.disabled || e.ctrlKey || e.metaKey || e.altKey && e.key !== 'ArrowDown') return;
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); open(el); }
      else if (/^\d$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); digit(el, +e.key); }
      else if ((e.key === 'Backspace' || e.key === 'Delete') && el.value) { e.preventDefault(); set(el, ''); }
    }, true);
    root.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target)) place(); }, { capture: true, passive: true });
    root.addEventListener('resize', place);
    new root.MutationObserver((list) => { for (const mu of list) mu.addedNodes.forEach(scan); if (pop && !cur.isConnected) close(); }).observe(doc.documentElement, { childList: true, subtree: true });
    scan(doc.documentElement);
  }
  if (root.document && root.MutationObserver) timePicker(root.document);

  /* ---------- CSV: applications out to a spreadsheet, and a spreadsheet of applications in ----------
     One row per vehicle, the application's own fields repeated on each of its rows: that is how people list guests in
     Excel. Excel is the other end of the file, so reading forgives what it does to a CSV that was opened and saved
     again (dates, lost leading zeros, Big5 instead of UTF-8) and writing guards against cells that would run as formulas. */
  const csv = (() => {
    const HEAD = ['申請編號', '狀態', '申請帳號', '申請單位', '申請人', 'Email', '停車校區', '活動日期', '結束日期', '活動名稱', '車號', '姓名', '聯絡電話', '進入時間', '離開時間', '隔日離開', '申請時間', '退回原因'];
    const NEED = ['申請單位', '申請人', 'Email', '停車校區', '活動日期', '活動名稱', '車號', '姓名', '聯絡電話', '進入時間', '離開時間'];
    const BOM = '\uFEFF';
    const guard = (s) => /^[=+\-@\t\r]/.test(s) ? "'" + s : s;                       // applicants type these cells, the reviewer opens them in Excel
    const clean = (s) => { s = String(s ?? '').trim(); return /^'[=+\-@\t\r]/.test(s) ? s.slice(1).trim() : s; };   // undoes guard()

    // every record of the text, blank ones included, so that a record's index is its spreadsheet row
    function scan(text) {
      text = String(text ?? '').replace(/^\uFEFF/, '');
      const count = { ',': 0, '\t': 0, ';': 0 };
      let q = false;
      for (const c of text.replace(/^[\r\n]+/, '')) { if (c === '"') q = !q; else if (!q && (c === '\n' || c === '\r')) break; else if (!q && c in count) count[c]++; }
      let sep = ',', top = 0;
      for (const d in count) if (count[d] > top) { top = count[d]; sep = d; }         // Excel in some locales saves with ; or tabs
      const out = []; let row = [], cell = '', quoted = false;
      const endRow = () => { row.push(cell); cell = ''; out.push(row); row = []; };
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
        else if (c === '"' && cell === '') quoted = true;
        else if (c === sep) { row.push(cell); cell = ''; }
        else if (c === '\r' || c === '\n') { if (c === '\r' && text[i + 1] === '\n') i++; endRow(); }
        else cell += c;
      }
      if (cell !== '' || row.length) endRow();
      return out;
    }
    const blank = (r) => r.every((c) => !String(c).trim());
    const parse = (text) => scan(text).filter((r) => !blank(r));
    const stringify = (rows) => rows.map((r) => r.map((c) => { c = String(c ?? ''); return /[,"\r\n]|^\s|\s$/.test(c) ? `"${c.replace(/"/g, '""')}"` : c; }).join(',')).join('\r\n');
    const decode = (bytes) => {
      const u = ArrayBuffer.isView(bytes) ? bytes : new Uint8Array(bytes);
      try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch { return new TextDecoder('big5').decode(u); }      // zh-TW Excel saves a plain "CSV" as Big5
    };
    const when = (iso) => { const d = new Date(iso); return `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const rowsOf = (r) => r.guests.map((g) => [r.id, statusOf(r).label, r.user || '', r.unit, r.applicant, r.email, r.campus, r.date, r.dateEnd && r.dateEnd !== r.date ? r.dateEnd : '', r.event,
      g.plate, g.name, g.phone, g.from, g.to, g.overnight ? '是' : '', when(r.createdAt), r.returned ? r.returned.reason : ''].map((c) => guard(String(c ?? ''))));

    // what Excel makes of a cell on the way through
    const normDate = (s) => { const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s); const t = m && `${m[1]}-${pad(m[2])}-${pad(m[3])}`; return t && isYmd(t) ? t : s; };
    const normTime = (s) => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s); return m && +m[1] < 24 && +m[2] < 60 ? `${pad(m[1])}:${m[2]}` : s; };
    const normPhone = (s) => /^[1-9]\d{7,8}$/.test(s) ? '0' + s : s;
    const normCampus = (s) => s === '博愛' || s === '天母' ? s + '校區' : s;
    const yes = (s) => /^(是|y|yes|true|1|v|✓)$/i.test(s);
    const timeBad = (v) => v && !/^\d\d:\d\d$/.test(v) ? '時間格式須為 HH:MM，例如 09:30' : '';
    const say = (col, msg) => msg.includes(col) ? msg : `${col}：${msg}`;           // the message alone may not say which column it is about

    // the problems of one application, as [row, text]: its own fields on its first row, each vehicle on its own row
    function problems(a, form, rows, guests) {
      const out = [], bad = (row, msg) => out.push([row, msg]);
      for (const [k, col] of [['unit', '申請單位'], ['applicant', '申請人'], ['email', 'Email'], ['campus', '停車校區'], ['event', '活動名稱']]) { const m = V[k](a[k], form); if (m) bad(rows[0], say(col, m)); }
      const dm = V.date(a.date, form, '');                                            // no 2-working-days rule here: the reviewer's automatic check already flags short notice
      if (dm) bad(rows[0], dm); else if (!isYmd(a.date)) bad(rows[0], '活動日期須是有效的日期，例如 2026-12-31');
      if (a.dateEnd) { if (!isYmd(a.dateEnd)) bad(rows[0], '結束日期須是有效的日期，例如 2026-12-31'); else if (isYmd(a.date)) { const m = V.dateEnd(a.dateEnd, form); if (m) bad(rows[0], m); } }
      guests.forEach((g, i) => {
        const m = { 車號: VG.plate(g.plate), 姓名: VG.name(g.name), 聯絡電話: VG.phone(g.phone), 進入時間: timeBad(g.from) || VG.from(g.from),
          離開時間: timeBad(g.to) || VG.to(g.to, timeBad(g.from) ? { ...g, from: '' } : g) };
        for (const col in m) if (m[col]) bad(rows[i], say(col, m[col]));
      });
      return out;
    }

    return {
      parse, stringify, decode,
      /** The applications in `list`, in that order, as one CSV text that opens in Excel with the Chinese intact. */
      export: (list) => BOM + stringify([HEAD, ...list.flatMap(rowsOf)]),
      template: () => BOM + stringify([HEAD]),
      /** Read a CSV text into a plan; nothing is written. See store.importAll for the writing half. */
      read(text, list = store.all()) {
        const plan = { fatal: '', ready: [], skipped: [], errors: [], cars: 0, bad: 0 };
        const recs = scan(text).map((cells, i) => ({ cells, row: i + 1 })).filter((x) => !blank(x.cells));
        if (!recs.length) { plan.fatal = '檔案是空的。'; return plan; }
        const col = Object.create(null);
        recs[0].cells.forEach((h, i) => { h = h.trim(); if (/^email$/i.test(h)) h = 'Email'; if (!(h in col)) col[h] = i; });
        const missing = NEED.filter((k) => !(k in col));
        if (missing.length) { plan.fatal = `缺少必要的欄位：${missing.join('、')}。請用「下載範本」的標題列。`; return plan; }
        if (recs.length < 2) { plan.fatal = '檔案裡只有標題列，沒有申請資料。'; return plan; }
        const have = new Set(list.map((r) => r.id)), groups = new Map();
        for (const { cells, row } of recs.slice(1)) {
          const f = (k) => k in col ? clean(cells[col[k]]) : '';
          const date = normDate(f('活動日期')), end = normDate(f('結束日期'));
          const a = { user: f('申請帳號'), unit: f('申請單位'), applicant: f('申請人'), email: f('Email'), campus: normCampus(f('停車校區')), date, dateEnd: end === date ? '' : end, event: f('活動名稱') };
          const id = f('申請編號'), key = id ? 'id:' + id : 'form:' + JSON.stringify([a.user, a.unit, a.applicant, a.email.toLowerCase(), a.campus, a.date, a.dateEnd, a.event]);
          if (!groups.has(key)) groups.set(key, { id, a, rows: [], guests: [] });
          const grp = groups.get(key);
          grp.rows.push(row);
          grp.guests.push({ plate: f('車號').toUpperCase(), name: f('姓名'), phone: normPhone(f('聯絡電話')), from: normTime(f('進入時間')), to: normTime(f('離開時間')), overnight: yes(f('隔日離開')) });
        }
        for (const { id, a, rows, guests } of groups.values()) {
          if (id && have.has(id)) { plan.skipped.push({ id, rows }); continue; }
          const form = { ...blankForm(), ...a, user: a.user || null, guests }, errs = problems(a, form, rows, guests);
          if (errs.length) { plan.bad++; plan.errors.push(...errs.map(([row, text]) => ({ row, id: id || null, text }))); continue; }
          plan.ready.push({ id: /^UT-\d{8}-\d{3}$/.test(id) ? id : null, form, rows });
          plan.cars += guests.length;
        }
        plan.errors.sort((x, y) => x.row - y.row);
        return plan;
      },
    };
  })();

  return { esc, pad, ymd, parseYmd, roc, stamp, HOLIDAYS, isWorkday, addWorkdays, filedOn, minDate, leadDays, dateRange, LEAD,
    normPlate, plateOK, blankGuest, blankForm, CAMPUSES, V, VG, FORM_KEYS, guestOK, formOK, STAGES, ROLES, statusOf, seeds, store, csv, session, profile, ui, KEY };
});
