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

test('parking spaces: totals, what is left, and the check a reviewer sees', () => {
  const S = U.store, now = at(2026, 12, 14);
  assert.deepEqual(S.capacity(), U.DEFAULT_SPOTS);
  assert.equal(S.setCapacity('博愛校區', 2), 2);
  assert.equal(S.setCapacity('博愛校區', '3'), 3);                                       // typed into the number box
  for (const bad of [-1, 1.5, 1000, '', 'abc', null]) assert.equal(S.setCapacity('博愛校區', bad), null);
  assert.equal(S.setCapacity('校本部', 5), null);
  assert.equal(fresh().store.capacity()['博愛校區'], 3);                                 // survives a reload
  assert.equal(S.capacity()['天母校區'], U.DEFAULT_SPOTS['天母校區']);

  const a = S.submit(form({ date: '2099-01-05', dateEnd: '2099-01-06', guests: [guest(), guest({ plate: 'XYZ-5678' })] }), 'u', now);
  assert.deepEqual(S.days(a), ['2099-01-05', '2099-01-06']);
  assert.deepEqual(S.spots('博愛校區', '2099-01-05'), { total: 3, used: 0, pending: 2, left: 3 });   // waiting cars do not take a space yet
  S.decide(a.id, 'head', 'approve'); S.decide(a.id, 'office', 'approve');
  assert.deepEqual(S.spots('博愛校區', '2099-01-06'), { total: 3, used: 2, pending: 0, left: 1 });
  assert.equal(S.spots('博愛校區', '2099-01-07').left, 3);
  assert.equal(S.spots('天母校區', '2099-01-05').used, 0);
  assert.equal(S.spots('博愛校區', '2099-01-05', a.id).left, 3);
  assert.deepEqual(S.spotDays('2099-01-01').map((d) => [d.date, d.campus['博愛校區'].left]), [['2099-01-05', 1], ['2099-01-06', 1]]);

  const b = S.submit(form({ date: '2099-01-06', guests: [guest({ plate: 'AAA-1111' }), guest({ plate: 'BBB-2222' })] }), 'u', now);
  const spot = (id) => S.checks(S.get(id)).find((c) => c.key === 'spots');
  assert.equal(spot(b.id).ok, false);
  assert.match(spot(b.id).text, /01\/06 剩 1 格.*需 2 格/);
  assert.equal(spot(a.id).ok, true);                                                    // an application does not crowd itself out
  S.setCapacity('博愛校區', 4);
  assert.equal(spot(b.id).ok, true);
  S.setCapacity('博愛校區', 1);
  assert.equal(S.spots('博愛校區', '2099-01-05').left, -1);                              // lowered below what is already approved
  S.undo(a.id, 'office');
  assert.equal(S.spots('博愛校區', '2099-01-05').left, 1);
});
