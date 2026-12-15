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
  // Temporary spaces each campus sets aside for guests until 事務組 changes the number on the reviewer's desk.
  // Placeholder figures, not the school's real ones.
  const DEFAULT_SPOTS = { '博愛校區': 20, '天母校區': 30 }, MAX_SPOTS = 999;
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
    return { records: Array.isArray(s.records) ? s.records.filter(validRec) : [], seeds: s.seeds && typeof s.seeds === 'object' ? s.seeds : {}, later: Array.isArray(s.later) ? s.later : [], role: ROLES[s.role] ? s.role : 'office',
      capacity: s.capacity && typeof s.capacity === 'object' ? s.capacity : {} };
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
      const s = load(), day = ymd(now).replace(/-/g, '');
      let seq = s.records.filter((r) => r.id.startsWith(`UT-${day}-`)).length + 1, id;
      do { id = `UT-${day}-${String(seq++).padStart(3, '0')}`; } while (s.records.some((r) => r.id === id));
      const at = now.toISOString();
      const rec = { id, user: user || null, createdAt: at, ...store._fields(form), stage: 1, returned: null, withdrawn: null, log: [{ role: 'applicant', action: 'submit', at, note: '', prev: 0 }] };
      s.records.unshift(rec); writeJSON(KEY, s); changed();
      return rec;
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

    /* ----- parking spaces -----
       Each campus has a number of temporary spaces, set by 事務組. One guest car takes one space on every day of its
       application. Only applications that are fully approved take a space; ones still being signed off are counted
       separately so a reviewer can see what is coming. */
    capacity() {
      const c = load().capacity, ok = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_SPOTS;
      return Object.fromEntries(CAMPUSES.map((k) => [k, ok(c[k]) ? c[k] : DEFAULT_SPOTS[k]]));
    },
    /** Set how many temporary spaces a campus has. Returns the stored number, or null when it is not a campus or a whole number from 0 to 999. */
    setCapacity(campus, n) {
      const v = typeof n === 'string' && n.trim() !== '' ? Number(n) : n;
      if (!CAMPUSES.includes(campus) || !Number.isInteger(v) || v < 0 || v > MAX_SPOTS) return null;
      const s = load(); s.capacity = { ...s.capacity, [campus]: v }; writeJSON(KEY, s); changed();
      return v;
    },
    /** Every day an application covers, as YYYY-MM-DD. */
    days(rec) {
      if (!rec || !/^\d{4}-\d{2}-\d{2}$/.test(rec.date || '')) return [];
      const out = [], end = rec.dateEnd && rec.dateEnd > rec.date ? rec.dateEnd : rec.date;
      for (const d = parseYmd(rec.date); out.length < 366 && ymd(d) <= end; d.setDate(d.getDate() + 1)) out.push(ymd(d));
      return out;
    },
    /** Spaces of one campus on one day: total, used (approved cars), pending (cars still being signed off), left.
        `exceptId` leaves one application out, to ask what is left for it. */
    spots(campus, date, exceptId = null, list = store.all()) {
      const total = store.capacity()[campus] ?? 0;
      let used = 0, pending = 0;
      for (const r of list) {
        if (r.id === exceptId || r.campus !== campus || r.withdrawn || r.returned || !store.days(r).includes(date)) continue;
        if (r.stage >= STAGES.length) used += r.guests.length; else pending += r.guests.length;
      }
      return { total, used, pending, left: total - used };
    },
    /** Days from `from` on that have any car booked or waiting, with both campuses' numbers. */
    spotDays(from = ymd(new Date()), limit = 14) {
      const list = store.all().filter((r) => !r.withdrawn && !r.returned);
      const days = [...new Set(list.flatMap((r) => store.days(r)))].filter((d) => d >= from).sort().slice(0, limit);
      return days.map((date) => ({ date, campus: Object.fromEntries(CAMPUSES.map((c) => [c, store.spots(c, date, null, list)])) }));
    },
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
      if (CAMPUSES.includes(rec.campus) && g.length) {       // enough spaces on every day it covers, not counting itself
        const all = store.all(), per = store.days(rec).map((d) => [d, store.spots(rec.campus, d, rec.id, all).left]);
        const short = per.filter(([, left]) => left < g.length);
        if (short.length) out.push({ ok: false, key: 'spots', text: `${rec.campus}車位不足：${short.map(([d, left]) => `${shortDate(d)} 剩 ${Math.max(0, left)} 格`).join('、')}，本件需 ${g.length} 格` });
        else if (per.length) out.push({ ok: true, key: 'spots', text: `${rec.campus}車位足夠：本件 ${g.length} 輛，當日剩 ${Math.min(...per.map((p) => p[1]))} 格` });
      }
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
  const PAGES = [['apply.html', '開車申請'], ['form.html', '快速表單'], ['status.html', '我的申請'], ['review.html', '審核端']];
  const ui = {
    /** The site header, the same on every page: mark and name, the four pages, the signed-in account. Anything a
        page already put inside <header id="topbar"> (the reviewer's role switch) stays, to the right of the links.
        `current` is the file name of this page. Safe to call again after signing in. */
    header(current) {
      const doc = root.document, bar = doc.getElementById('topbar'); if (!bar) return;
      bar.querySelectorAll('[data-gen]').forEach((el) => el.remove());
      const user = session.user();
      bar.insertAdjacentHTML('afterbegin', `<a class="brand" data-gen href="apply.html" aria-label="臺北市立大學臨時停車申請">
          <img class="mark" src="assets/img/utaipei-emblem.png" alt="" width="30" height="34">
          <span class="wm"><b>臨時停車申請</b><small>臺北市立大學</small></span></a>
        <nav class="sitenav" data-gen aria-label="網站導覽"><ul id="navmenu">${PAGES.map(([href, name]) => `<li><a href="${href}"${href === current ? ' aria-current="page"' : ''}>${name}</a></li>`).join('')}
          ${user ? `<li class="acct"><span class="who" title="目前登入的帳號"><i aria-hidden="true">${esc(user.slice(0, 1).toUpperCase())}</i>${esc(user)}</span><button class="linkbtn" type="button" data-signout>登出</button></li>` : ''}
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

  return { esc, pad, ymd, parseYmd, roc, stamp, HOLIDAYS, isWorkday, addWorkdays, filedOn, minDate, leadDays, dateRange, LEAD,
    normPlate, plateOK, blankGuest, blankForm, CAMPUSES, DEFAULT_SPOTS, V, VG, FORM_KEYS, guestOK, formOK, STAGES, ROLES, statusOf, seeds, store, session, profile, ui, KEY };
});
