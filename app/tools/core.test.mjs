// Unit tests for assets/core.js (dates, field rules, the record store). usage: node --test tools/core.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const CORE = require.resolve('../assets/core.js');
function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, clear: () => m.clear() };
}
const storage = fakeStorage();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
const fresh = () => { delete require.cache[CORE]; return require(CORE); };
let U = fresh();
beforeEach(() => { storage.clear(); U = fresh(); });

const guest = (over = {}) => ({ plate: 'abc-1234', name: '王委員', phone: '0912345678', from: '09:00', to: '12:00', overnight: false, ...over });
const form = (over = {}) => ({ unit: ' 體育學系 ', applicant: '王小明', email: 'wang@utaipei.edu.tw', campus: '博愛校區', date: '2099-01-05', dateEnd: '', event: '評鑑訪視', guests: [guest()], agree: true, ...over });
const at = (y, m, d, h = 10) => new Date(y, m - 1, d, h);

test('working days skip weekends and public holidays', () => {
  assert.equal(U.ymd(U.addWorkdays(at(2026, 12, 23), 2)), '2026-12-28');          // Thu 24, (Fri 25 holiday), Mon 28
  assert.equal(U.minDate(at(2026, 12, 23)), '2026-12-28');
  assert.equal(U.minDate(at(2026, 12, 19)), '2026-12-23');                         // filed on a Saturday: counts from Monday
  assert.equal(U.minDate(at(2026, 12, 14)), '2026-12-16');
  assert.equal(U.isWorkday(at(2026, 12, 25)), false);
});
test('lead days are counted the same way the earliest date is', () => {
  const filed = at(2026, 12, 23).toISOString();
  assert.equal(U.leadDays(filed, '2026-12-28'), 2);
  assert.equal(U.leadDays(filed, '2026-12-24'), 1);
  assert.equal(U.leadDays(filed, '2026-12-23'), 0);
  assert.equal(U.leadDays(filed, U.minDate(at(2026, 12, 23))), U.LEAD);
});
test('field rules', () => {
  assert.equal(U.V.email('wang@utaipei.edu.tw'), '');
  assert.notEqual(U.V.email('not-an-email'), '');
  assert.notEqual(U.V.unit('   '), '');
  assert.notEqual(U.V.campus('校本部'), '');
  assert.match(U.V.date('2026-12-15', {}, '2026-12-16'), /工作天/);
  assert.equal(U.V.date('2026-12-16', {}, '2026-12-16'), '');
  assert.notEqual(U.V.dateEnd('2099-01-04', { date: '2099-01-05' }), '');
  assert.equal(U.V.dateEnd('', { date: '2099-01-05' }), '');
  assert.equal(U.VG.plate('abc-1234'), '');
  assert.equal(U.VG.plate('1234-XY'), '');
  assert.notEqual(U.VG.plate('AB-12'), '');
  assert.notEqual(U.VG.plate('ABCDEF'), '');                                        // no digit
  for (const ok of ['0912345678', '0987-654-321', '02-23113040', '+886912345678']) assert.equal(U.VG.phone(ok), '', ok);
  for (const bad of ['12345', '0912', 'abc']) assert.notEqual(U.VG.phone(bad), '', bad);
  assert.notEqual(U.VG.to('08:00', guest({ from: '09:00' })), '');
  assert.equal(U.VG.to('06:00', guest({ from: '22:00', overnight: true })), '');
  assert.equal(U.formOK(form()), true);
  assert.equal(U.formOK(form({ guests: [] })), false);
  assert.equal(U.formOK(form({ guests: [guest(), guest({ name: '' })] })), false);
});
test('submit stores a clean record and numbers them by day', () => {
  assert.equal(U.store.submit(form({ email: 'x' }), 'u1'), null);
  const now = at(2026, 12, 14);
  const a = U.store.submit(form(), 'u1', now), b = U.store.submit(form(), 'u2', now);
  assert.equal(a.id, 'UT-20261214-001'); assert.equal(b.id, 'UT-20261214-002');
  assert.equal(a.unit, '體育學系'); assert.equal(a.guests[0].plate, 'ABC-1234');
  assert.equal(a.stage, 1); assert.equal(a.log[0].action, 'submit'); assert.equal('agree' in a, false);
  assert.deepEqual(U.store.mine('u1').map((r) => r.id), [a.id]);
  assert.deepEqual(U.store.mine(null), []);
  assert.deepEqual(U.store.find('abc1234', U.store.mine('u2')).map((r) => r.id), [b.id]);
  assert.equal(U.store.submit(form({ date: '2026-12-15' }), 'u1', now), null);       // inside two working days
});
test('sign-off chain: approve, return, resubmit, approve, file', () => {
  const r = U.store.submit(form(), 'u1'), S = U.store;
  assert.equal(U.statusOf(r).key, 'head');
  assert.equal(S.decide(r.id, 'office', 'approve'), null);                           // not this desk's turn
  assert.equal(S.decide(r.id, 'head', 'return', '  '), null);                        // a reason is required
  assert.equal(S.decide(r.id, 'head', 'approve').stage, 2);
  const back = S.decide(r.id, 'office', 'return', '車號請再確認');
  assert.equal(back.returned.reason, '車號請再確認'); assert.equal(U.statusOf(back).key, 'returned');
  assert.equal(S.decide(r.id, 'office', 'approve'), null);                           // returned: nobody can act on it
  assert.equal(S.queue('office').some((x) => x.id === r.id), false);
  assert.equal(S.resubmit(r.id, form({ email: 'bad' })), null);
  const again = S.resubmit(r.id, form({ guests: [guest({ plate: 'XYZ-5678' })] }));
  assert.equal(again.stage, 1); assert.equal(again.returned, null); assert.equal(again.guests[0].plate, 'XYZ-5678'); assert.equal(again.id, r.id);
  assert.equal(S.canUndo(again, 'office'), false);
  assert.equal(S.processed('office').some((x) => x.id === r.id) || S.processed('head').some((x) => x.id === r.id), false);   // back in the queue, so not in anyone's done tray                                    // the applicant acted since
  assert.equal(S.resubmit(r.id, form()), null);                                       // only a returned one can be sent again
  S.decide(r.id, 'head', 'approve'); const done = S.decide(r.id, 'office', 'approve', '已建檔');
  assert.equal(done.stage, 3); assert.equal(U.statusOf(done).key, 'done');
  assert.deepEqual(done.log.map((l) => l.action), ['submit', 'approve', 'return', 'resubmit', 'approve', 'approve']);
  assert.equal(S.withdraw(r.id), null);                                               // already filed
  assert.equal(S.get(r.id).stage, 3);                                                 // survives a re-read from storage
});
test('undo puts the last decision back, once', () => {
  const r = U.store.submit(form(), 'u1'), S = U.store;
  S.decide(r.id, 'head', 'approve');
  assert.equal(S.undo(r.id, 'office'), null);
  assert.equal(S.undo(r.id, 'head').stage, 1);
  assert.equal(S.undo(r.id, 'head'), null);                                           // the applicant's own entry is not undone
  S.decide(r.id, 'head', 'return', '資料不全');
  const u = S.undo(r.id, 'head'); assert.equal(u.returned, null); assert.equal(u.stage, 1);
});
test('withdraw takes an application off the desks', () => {
  const r = U.store.submit(form(), 'u1'), S = U.store;
  assert.equal(S.queue('head').some((x) => x.id === r.id), true);
  const w = S.withdraw(r.id);
  assert.equal(U.statusOf(w).key, 'withdrawn');
  assert.equal(S.queue('head').some((x) => x.id === r.id), false);
  assert.equal(S.decide(r.id, 'head', 'approve'), null);
  assert.equal(S.withdraw(r.id), null);
  assert.equal(S.withdraw('UT-DEMO-104'), null);                                      // demo records are not the applicant's
});
test('demo applications: queues, overlay and reset', () => {
  const S = U.store, ids = (l) => l.map((r) => r.id);
  assert.deepEqual(ids(S.queue('office')), ['UT-DEMO-101', 'UT-DEMO-102', 'UT-DEMO-103']);
  assert.deepEqual(ids(S.queue('head')), ['UT-DEMO-104', 'UT-DEMO-105']);
  S.decide('UT-DEMO-104', 'head', 'approve');
  assert.equal(S.get('UT-DEMO-104').stage, 2);
  assert.deepEqual(ids(S.processed('head')), ['UT-DEMO-104']);
  S.setLater('UT-DEMO-101');
  assert.equal(ids(S.queue('office')).at(-1), 'UT-DEMO-101');
  S.setRole('head'); assert.equal(S.role(), 'head');
  S.resetDemo();
  assert.deepEqual(ids(S.queue('head')), ['UT-DEMO-104', 'UT-DEMO-105']);
  assert.equal(S.role(), 'head');
});
test('search: words, plates, event date', () => {
  const S = U.store, ids = (l) => l.map((r) => r.id), demo = S.all().filter((r) => r.demo), find = (c) => ids(S.search(c, demo));
  assert.deepEqual(find({}), ['UT-DEMO-103', 'UT-DEMO-105', 'UT-DEMO-104', 'UT-DEMO-102', 'UT-DEMO-101']);      // newest first
  assert.deepEqual(find({ q: 'abc 1234' }), ['UT-DEMO-101']);
  assert.deepEqual(find({ q: 'demo-104' }), ['UT-DEMO-104']);
  assert.deepEqual(find({ q: '天母 評鑑' }), ['UT-DEMO-101']);
  assert.deepEqual(find({ q: '天母 口試' }), []);
  const r = { ...demo[0], id: 'X', date: '2027-03-02', dateEnd: '2027-03-04' }, on = (date) => S.search({ date }, [r]).length;
  assert.deepEqual(['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05'].map(on), [0, 1, 1, 1, 0]);
});
test('automatic checks', () => {
  const S = U.store, bad = (id) => S.checks(S.get(id)).filter((c) => !c.ok);
  assert.equal(bad('UT-DEMO-101').length, 0);
  assert.equal(bad('UT-DEMO-102').length, 3);                                         // plate format, duplicate plate, times
  assert.deepEqual(bad('UT-DEMO-103').map((c) => c.key), ['date']);
  const r = S.submit(form({ guests: [guest({ from: '22:00', to: '06:00', overnight: true })] }), 'u1');
  assert.equal(S.checks(r).some((c) => c.times), false);                              // overnight stay is not a time error
  const clash = S.submit(form({ date: S.get('UT-DEMO-101').date, guests: [guest({ plate: 'ABC1234' })] }), 'u1');   // same plate, same day as the demo one
  assert.equal(S.checks(clash).some((c) => /同一天/.test(c.text)), true);
});
test('records saved by the proof-of-concept pages are carried over', () => {
  const old = { id: 'UT-20261201-001', user: 'u1', createdAt: at(2026, 12, 1).toISOString(), unit: 'a', applicant: 'b', email: 'c@d.e', campus: '博愛校區', date: '2026-12-10', event: 'e', guests: [guest()], stage: 1 };
  storage.setItem('utp-scroll-poc-v1', JSON.stringify([old, { broken: true }]));
  storage.setItem('utp-review-poc-v1', JSON.stringify({ role: 'head', later: [], over: { 'UT-20261201-001': { stage: 2, returned: null, log: [{ role: 'head', action: 'approve', at: at(2026, 12, 2).toISOString(), note: '', prev: 1 }] }, 'UT-DEMO-104': { stage: 2, returned: null, log: [] } } }));
  U = fresh();
  assert.equal(U.store.mine('u1').length, 1);
  assert.equal(U.store.get('UT-20261201-001').stage, 2);
  assert.equal(U.store.get('UT-DEMO-104').stage, 2);
  assert.equal(U.store.role(), 'head');
  assert.ok(storage.getItem(U.KEY));
});
test('session and remembered applicant details', () => {
  assert.equal(U.session.user(), null);
  assert.equal(U.session.signIn('  '), null);
  assert.equal(U.session.signIn(' sport-office '), 'sport-office');
  assert.equal(U.session.user(), 'sport-office');
  U.profile.save('sport-office', form());
  assert.deepEqual(U.profile.fill(U.blankForm(), 'sport-office').unit, '體育學系');
  assert.equal(U.profile.fill(U.blankForm(), 'someone-else').unit, '');
  assert.equal(U.profile.fill({ ...U.blankForm(), unit: '已填' }, 'sport-office').unit, '已填');
  U.session.signOut(); assert.equal(U.session.user(), null);
});
test('change listeners fire on writes', () => {
  let n = 0; const off = U.store.onChange(() => n++);
  const r = U.store.submit(form(), 'u1'); U.store.decide(r.id, 'head', 'approve');
  assert.equal(n, 2); off(); U.store.withdraw(r.id); assert.equal(n, 2);
});
test('works for the visit when storage is blocked', () => {
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('blocked'); }, configurable: true });
  try {
    U = fresh();
    const r = U.store.submit(form(), 'u1');
    assert.equal(U.store.get(r.id).id, r.id);
    assert.equal(U.session.signIn('u1'), 'u1'); assert.equal(U.session.user(), 'u1');
  } finally { Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true }); }
});
test('text is escaped', () => { assert.equal(U.esc('<b a="1">&\'</b>'), '&lt;b a=&quot;1&quot;&gt;&amp;&#39;&lt;/b&gt;'); });

/* ---------- CSV: export, import ---------- */
const HEAD = ['申請編號', '狀態', '申請帳號', '申請單位', '申請人', 'Email', '停車校區', '活動日期', '結束日期', '活動名稱', '車號', '姓名', '聯絡電話', '進入時間', '離開時間', '隔日離開', '申請時間', '退回原因'];
const BASE = { 申請單位: '體育學系', 申請人: '王小明', Email: 'wang@utaipei.edu.tw', 停車校區: '博愛校區', 活動日期: '2099-01-05', 活動名稱: '評鑑訪視', 車號: 'ABC-1234', 姓名: '王委員', 聯絡電話: '0912345678', 進入時間: '09:00', 離開時間: '12:00' };
const sheet = (rows, head = HEAD) => U.csv.stringify([head, ...rows.map((o) => head.map((h) => o[h] ?? ''))]);
const app = (over = {}) => ({ ...BASE, ...over });

test('csv: parse and stringify round-trip awkward cells', () => {
  const rows = [['a,b', 'say "hi"', 'line1\nline2', 'x\r\ny', ' padded ', 'plain', ''], ['2', '3', '', '', '', '', 'z']];
  assert.deepEqual(U.csv.parse(U.csv.stringify(rows)), rows);
  assert.equal(U.csv.stringify([['a', 'b'], ['c,d', ' e']]), 'a,b\r\n"c,d"," e"');
  assert.deepEqual(U.csv.parse('\uFEFFa,b\r\n1,2'), [['a', 'b'], ['1', '2']]);                       // BOM stripped
  assert.deepEqual(U.csv.parse('a,b\r1,2\n3,4\r\n'), [['a', 'b'], ['1', '2'], ['3', '4']]);          // CR, LF and CRLF line ends
  assert.deepEqual(U.csv.parse('a,b\n\n , \n1,2\n'), [['a', 'b'], ['1', '2']]);                      // all-blank rows dropped
  assert.deepEqual(U.csv.parse('a;b;c\n1,5;2;3'), [['a', 'b', 'c'], ['1,5', '2', '3']]);
  assert.deepEqual(U.csv.parse('a\tb\n1\t"2\t3"'), [['a', 'b'], ['1', '2\t3']]);
  assert.deepEqual(U.csv.parse(''), []);
});
test('csv: exported applications are all skipped here, and come back whole in a fresh store', () => {
  const S = U.store, now = at(2026, 12, 14);
  S.submit(form({ event: '評鑑, "訪視"', dateEnd: '2099-01-07', guests: [guest(), guest({ plate: 'XYZ-5678', name: '李委員', overnight: true, from: '22:00', to: '06:00' })] }), 'u1', now);
  const b = S.submit(form({ unit: '音樂學系', campus: '天母校區', email: 'b@utaipei.edu.tw' }), 'u2', now);
  S.decide(b.id, 'head', 'return', '請補資料');
  const all = S.all(), text = U.csv.export(all);
  assert.ok(text.startsWith('\uFEFF' + HEAD.join(',') + '\r\n'));
  assert.equal(U.csv.parse(text).length, 1 + all.reduce((n, r) => n + r.guests.length, 0));
  const same = U.csv.read(text);
  assert.equal(same.fatal, ''); assert.equal(same.ready.length, 0); assert.equal(same.skipped.length, all.length); assert.equal(same.errors.length, 0);
  const rows = U.csv.parse(text), status = rows.find((r) => r[0] === b.id);
  assert.equal(status[1], '已退回，待修改'); assert.equal(status[17], '請補資料'); assert.equal(status[2], 'u2');
  assert.equal(rows.find((r) => r[0] === all[0].id)[8], all[0].dateEnd);
  storage.clear(); U = fresh();
  const plan = U.csv.read(text), mine = all.filter((r) => !r.demo);
  assert.equal(plan.skipped.length, all.length - mine.length);                                         // the demo ones exist in any store
  assert.deepEqual(plan.ready.map((x) => x.id), mine.map((r) => r.id));
  plan.ready.forEach((x, i) => { for (const k of ['unit', 'applicant', 'email', 'campus', 'date', 'dateEnd', 'event', 'guests']) assert.deepEqual(x.form[k], mine[i][k], k); assert.equal(x.form.user, mine[i].user); });
  assert.equal(plan.cars, mine.reduce((n, r) => n + r.guests.length, 0));
});
test('csv: what Excel does to a re-saved file is put right', () => {
  const m = { 活動日期: '2099/1/5', 停車校區: '博愛', 進入時間: '9:00', 離開時間: '12:00:00', 聯絡電話: '912345678' };
  const plan = U.csv.read(sheet([app(m), app({ ...m, 車號: 'xyz-5678', 聯絡電話: "'+886912345678", 隔日離開: '是', 進入時間: '09:00:00', 離開時間: '06:00' })]));
  assert.equal(plan.errors.length, 0, JSON.stringify(plan.errors)); assert.equal(plan.ready.length, 1);
  const f = plan.ready[0].form;
  assert.equal(f.date, '2099-01-05'); assert.equal(f.campus, '博愛校區'); assert.equal(f.user, null);
  assert.deepEqual(f.guests, [{ plate: 'ABC-1234', name: '王委員', phone: '0912345678', from: '09:00', to: '12:00', overnight: false },
    { plate: 'XYZ-5678', name: '王委員', phone: '+886912345678', from: '09:00', to: '06:00', overnight: true }]);
  assert.equal(U.csv.read(sheet([app({ 活動日期: '2099.02.30' })])).errors.length, 1);                 // not a real day
  assert.match(U.csv.read(sheet([app({ 進入時間: '25:00' })])).errors[0].text, /進入時間/);
});
test('csv: rows become applications by number, or by identical application fields', () => {
  const plan = U.csv.read(sheet([app(), app({ 活動名稱: '另一場', 車號: 'DEF-3690' }), app({ 車號: 'GHJ-4812' }), app({ 申請編號: 'UT-20250101-007', 車號: 'KLM-2468' }), app({ 申請編號: 'UT-20250101-007', 活動名稱: '打錯的名稱', 車號: 'NPQ-7531' })]));
  assert.equal(plan.errors.length, 0, JSON.stringify(plan.errors));
  assert.deepEqual(plan.ready.map((x) => [x.id, x.form.event, x.form.guests.map((g) => g.plate)]), [
    [null, '評鑑訪視', ['ABC-1234', 'GHJ-4812']], [null, '另一場', ['DEF-3690']], ['UT-20250101-007', '評鑑訪視', ['KLM-2468', 'NPQ-7531']]]);
  assert.deepEqual(plan.ready.map((x) => x.rows), [[2, 4], [3], [5, 6]]);
  assert.equal(plan.cars, 5);
  assert.equal(U.csv.read(sheet([app({ 申請編號: 'foreign-1' })])).ready[0].id, null);                 // not a number of ours: a new one is assigned
});
test('csv: a bad row rejects only its application; a bad file says why', () => {
  const text = sheet([app(), app({ 活動名稱: '壞的', 車號: 'AB' }), app({ 活動名稱: '好的', 申請人: '' })]).replace('\r\n', '\r\n\r\n');   // a blank line is a spreadsheet row too
  const plan = U.csv.read(text);
  assert.deepEqual(plan.ready.map((x) => x.form.event), ['評鑑訪視']);
  assert.equal(plan.bad, 2);
  assert.deepEqual(plan.errors.map((e) => e.row), [4, 5]);
  assert.match(plan.errors[0].text, /車號/); assert.match(plan.errors[1].text, /申請人/);
  const dropped = U.csv.read(sheet([app()], HEAD.filter((h) => h !== '車號')));
  assert.match(dropped.fatal, /車號/); assert.equal(dropped.ready.length, 0);
  assert.notEqual(U.csv.read('').fatal, ''); assert.notEqual(U.csv.read('\uFEFF').fatal, '');
  assert.notEqual(U.csv.read(U.csv.template()).fatal, '');                                              // only the header row
  assert.equal(U.csv.read(sheet([app({ 活動日期: '2000-01-05' })])).errors.length, 0);                  // short notice is the reviewer's check, not a reason to refuse
  assert.match(U.csv.read(sheet([app({ 結束日期: '2099-01-04' })])).errors[0].text, /結束日期/);
});
test('csv: importAll files them at the unit head’s desk, once', () => {
  const S = U.store, now = at(2026, 12, 14), first = S.submit(form(), 'u1', now);
  const plan = U.csv.read(sheet([app(), app({ 活動名稱: '第二場' }), app({ 申請編號: 'UT-20250101-007', 活動名稱: '舊編號' }), app({ 申請帳號: 'u9', 活動名稱: '有帳號' }), app({ 申請編號: first.id, 活動名稱: '已有' })]));
  assert.equal(plan.skipped.length, 1); assert.equal(plan.ready.length, 4);
  let n = 0; S.onChange(() => n++);
  const made = S.importAll(plan.ready, now);
  assert.equal(n, 1);
  assert.deepEqual(made.map((r) => r.id), ['UT-20261214-002', 'UT-20261214-003', 'UT-20250101-007', 'UT-20261214-004']);
  for (const r of made) { assert.equal(r.stage, 1); assert.equal(r.imported, true); assert.equal(r.log.length, 1); assert.equal(r.log[0].note, '由審核端從 CSV 匯入'); assert.equal(r.createdAt, now.toISOString()); }
  assert.ok(made.every((r) => S.queue('head').some((q) => q.id === r.id)));
  assert.deepEqual(S.mine('u9').map((r) => r.event), ['有帳號']); assert.equal(made[0].user, null);
  assert.equal(S.get('UT-20250101-007').imported, true);
  assert.equal(new Set(S.all().map((r) => r.id)).size, S.all().length);
  assert.deepEqual(S.importAll(plan.ready, now), []); assert.equal(n, 1);                              // nothing new: no write, no change
  assert.equal(S.all().filter((r) => r.imported).length, 4);
});
test('csv: text that would run as a formula is guarded on the way out and restored on the way in', () => {
  const r = U.store.submit(form({ event: '=HYPERLINK("http://x","y")', guests: [guest({ phone: '+886912345678' })] }), 'u1');
  const text = U.csv.export([r]), row = U.csv.parse(text)[1];
  assert.equal(row[9], `'=HYPERLINK("http://x","y")`); assert.equal(row[12], "'+886912345678");
  const f = U.csv.read(text, []).ready[0].form;
  assert.equal(f.event, '=HYPERLINK("http://x","y")'); assert.equal(f.guests[0].phone, '+886912345678');
  assert.equal(U.csv.read(text, []).ready[0].id, r.id);
});
test('csv: decode takes UTF-8 with or without a BOM, and falls back to Big5', () => {
  const utf8 = new TextEncoder().encode('臨停申請');
  assert.equal(U.csv.decode(Uint8Array.of(0xEF, 0xBB, 0xBF, ...utf8)), '臨停申請');
  assert.equal(U.csv.decode(utf8), '臨停申請');
  assert.equal(U.csv.decode(utf8.buffer.slice(utf8.byteOffset, utf8.byteOffset + utf8.byteLength)), '臨停申請');   // an ArrayBuffer, as File.arrayBuffer() gives
  assert.equal(U.csv.decode(Uint8Array.of(193, 123, 176, 177, 165, 211, 189, 208)), '臨停申請');           // the same four characters as Big5 (Python 'big5' encoder)
});
