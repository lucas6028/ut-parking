// End-to-end check of the site as a whole in headless Edge: home page, plain form, "my applications", and one
// application travelling between the applicant pages and the reviewer's desk (returned, fixed, approved, filed).
// usage: node tools/site-e2e.mjs [outDir]      → prints PASS/FAIL per check, writes screenshots to outDir
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { open, pageUrl, sleep } from './cdp.mjs';

const { check, send, js, until, shot, viewport, setVal, click, finish } = await open({ port: 9348, tag: 'site' });
const go = async (page, ready = '!!window.UTP') => { const [file, query] = page.split('?'); await send('Page.navigate', { url: pageUrl(file) + (query ? '?' + query : '') }); await until(`document.readyState === 'complete' && ${ready}`); await sleep(150); };
const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`);
const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const noSideScroll = () => js(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`);
const errOf = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).closest('.field').querySelector('.err').textContent`);
const fillGuest = async (i, g) => { for (const k of ['plate', 'name', 'phone', 'from', 'to']) await setVal(`#g-${i}-${k}`, g[k]); };

try {
  // ---- entry ----
  await send('Page.navigate', { url: pageUrl('apply.html') });
  check('entry: the old apply.html address lands on the drive-through page, now the index', await until(`location.pathname.endsWith('/index.html') && !!window.UTP`));

  // ---- plain form ----
  await go('form.html');
  check('form: says plainly that it is a course project, not the university’s system, and points to the official form', (await text('.brand small')) === '臺北市立大學' && (await text('.sitefoot')).includes('非臺北市立大學官方系統') && (await js(`!!document.querySelector('.sitefoot a[href*="affair.utaipei.edu.tw"]')`)));
  check('form: menu shows the four pages in the bar, this one marked, no account yet, and the title links to the drive-through', (await count('#navmenu li:not(.gh) > a')) === 4 && (await js(`document.querySelector('#navmenu a[aria-current=page]').getAttribute('href') === 'form.html' && getComputedStyle(document.querySelector('.navbtn')).display === 'none' && !document.querySelector('#navmenu .acct') && document.querySelector('.brand').getAttribute('href') === 'index.html'`)));
  const links = await js(`[...new Set([...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => !/^https?:/.test(h)))]`);
  check('form: every local link leads to a file that exists', links.length >= 4 && links.every((h) => fs.existsSync(fileURLToPath(pageUrl(h.split('?')[0])))), links.join(' '));
  check('type: headings and the site name load the bundled serif; body text stays in the system sans', await js(`document.fonts.ready.then(() => [...document.fonts].some((f) => f.family.includes('UTP Serif') && f.status === 'loaded') && getComputedStyle(document.querySelector('h1')).fontFamily.includes('UTP Serif') && getComputedStyle(document.querySelector('.brand b')).fontFamily.includes('UTP Serif') && !getComputedStyle(document.querySelector('.lede')).fontFamily.includes('Serif'))`));
  check('form: asks to sign in first', (await count('#signin form')) === 1 && (await count('#appform')) === 0);
  await click('#signin button[type=submit]');
  check('sign-in: empty account is refused with a message', (await errOf('#si-account')) !== '' && (await js(`document.activeElement.id`)) === 'si-account');
  await setVal('#si-account', 'music-office'); await setVal('#si-password', 'demo1234'); await click('#signin button[type=submit]');
  check('sign-in: the form appears and the menu shows the account', (await count('#appform')) === 1 && (await text('#navmenu .acct')).includes('music-office') && (await js(`UTP.session.user()`)) === 'music-office');
  check('sign-in: the password is not stored anywhere', await js(`!Object.keys(localStorage).some((k) => localStorage.getItem(k).includes('demo1234'))`));
  await click('#btn-submit');
  check('form: sending it empty marks every missing field and goes to the first one', (await js(`document.activeElement.id`)) === 'f-unit' && (await text('#form-err')).includes('個欄位需要修正') && (await errOf('#f-unit')) !== '' && (await text('#err-campus')) !== '' && (await errOf('#g-0-plate')) !== '' && (await js(`UTP.store.mine('music-office').length`)) === 0);
  await shot('s02-form-errors.jpg');

  // ---- time fields: a list of times in place of the browser's own picker ----
  const times = () => js(`(() => { const p = document.querySelector('.timepop'); if (!p) return null; const o = [...p.children], top = p.getBoundingClientRect().top; return { n: o.length, first: o[0].textContent, last: o.at(-1).dataset.t, top: o.find((b) => b.getBoundingClientRect().top >= top).dataset.t, sel: p.querySelector('[aria-selected=true]')?.dataset.t || '', held: document.activeElement.dataset.t || '' }; })()`);
  const press = (key) => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
  const shut = () => js(`!document.querySelector('.timepop') && document.activeElement.id`);
  await click('#g-0-from'); let t = await times();
  check('time: the field opens the whole day in half hours, starting at 08:00', !!t && t.n === 48 && t.first === '00:00' && t.last === '23:30' && t.top === '08:00' && t.sel === '' && (await js(`document.getElementById('g-0-from').getAttribute('aria-expanded')`)) === 'true', JSON.stringify(t));
  await click('.timepop [data-t="09:30"]');
  check('time: one click fills the field, closes the list and clears the error', (await shut()) === 'g-0-from' && (await js(`(() => { const el = document.getElementById('g-0-from'); return el.value === '09:30' && el.parentNode.querySelector('.datev').textContent === '09:30' && el.getAttribute('aria-expanded') === 'false'; })()`)) && (await errOf('#g-0-from')) === '');
  await click('#g-0-to'); t = await times();
  check('time: the leaving time lists only what comes after the entering time, each with the length of the stay', !!t && t.first === '10:0030 分' && t.n === 28 && (await text('.timepop [data-t="12:00"] small')) === '2 小時 30 分', JSON.stringify(t));
  await js(`document.getElementById('g-0-to').scrollIntoView({ block: 'center' })`); await sleep(150); await shot('s02b-time-list.jpg');
  await press('ArrowDown'); await press('ArrowDown'); await press('End'); await press('Home'); await press('PageDown');
  check('time: the arrow keys walk the list', (await times()).held === '13:00');
  await js(`document.activeElement.click()`);
  check('time: the choice is kept and shown in the middle of the list when it opens again', (await shut()) === 'g-0-to' && (await js(`document.getElementById('g-0-to').value`)) === '13:00' && (await press(' '), t = await times(), t.sel === '13:00' && t.held === '13:00' && await js(`(() => { const p = document.querySelector('.timepop').getBoundingClientRect(), b = document.activeElement.getBoundingClientRect(); return Math.abs(p.top + p.height / 2 - b.top - b.height / 2) < 2; })()`)), JSON.stringify(t));
  await press('Escape');
  check('time: Escape closes the list and leaves the time alone', (await shut()) === 'g-0-to' && (await js(`document.getElementById('g-0-to').value`)) === '13:00');
  await js(`document.getElementById('g-0-from').focus()`); for (const d of '1315') await press(d);
  check('time: digits typed on the field set any minute, and the leaving time counts from it', (await js(`document.getElementById('g-0-from').value`)) === '13:15' && (await click('#g-0-to'), t = await times(), t.first === '13:3015 分' && t.sel === ''), JSON.stringify(t));
  await press('Escape'); await click('#g-0-overnight'); await click('#g-0-to'); t = await times();
  check('time: a car that leaves the next day gets the whole day to choose from', t.n === 48 && t.first === '00:00' && t.sel === '13:00', JSON.stringify(t));
  await press('Escape'); await click('#g-0-overnight'); await press('Backspace');
  check('time: Backspace on the field empties it, and a value that is not a time is refused as type=time did', (await js(`(() => { const a = document.getElementById('g-0-overnight'), el = document.getElementById('g-0-to'); a.focus(); el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })); const cleared = el.value === '' && el.parentNode.querySelector('.datev').textContent === '選擇時間'; el.value = '25:00'; const bad = el.value; el.value = '7:5'; return cleared && bad === '' && el.value === ''; })()`)));
  const MIN = await js(`UTP.minDate()`);
  const today = await js(`UTP.ymd(new Date())`);
  await setVal('#f-unit', '音樂學系'); await setVal('#f-applicant', '林助教'); await setVal('#f-email', 'lin@utaipei.edu.tw');
  await js(`document.querySelector('input[name=campus][value="博愛校區"]').click()`);
  await setVal('#f-date', today); await setVal('#f-event', '<i>碩士班</i>學位考試');
  await fillGuest(0, { plate: 'kLm-2468', name: '口試委員一', phone: '12345', from: '13:30', to: '17:00' });
  check('form: plate is upper-cased as it is typed', (await js(`document.getElementById('g-0-plate').value`)) === 'KLM-2468');
  await click('#f-agree'); await click('#btn-submit');
  check('form: a date inside two working days and a bad phone number are refused', (await errOf('#f-date')).includes('工作天') && (await errOf('#g-0-phone')) !== '' && (await js(`document.activeElement.id`)) === 'f-date' && (await count('#done')) === 0);
  await setVal('#f-date', MIN); await setVal('#g-0-phone', '0912-345-678');
  await click('#btn-add');
  check('form: a second car can be added and removed', (await count('.guest')) === 2 && (await js(`document.activeElement.id`)) === 'g-1-plate' && (await click('[data-remove="1"]'), (await count('.guest')) === 1));
  await click('#f-agree'); await click('#btn-submit');
  check('form: agreement is required', (await text('#form-err')).includes('同意') && (await count('#done')) === 0);
  await click('#f-agree'); await click('#btn-submit');
  const ID = await text('#done-id');
  check('form: sent, with an application number and the chain at the unit head', /^UT-\d{8}-\d{3}$/.test(ID) && (await js(`document.activeElement.id`)) === 'done-title' && (await js(`(() => { const r = UTP.store.get(${JSON.stringify(ID)}); return r.user === 'music-office' && r.stage === 1 && r.unit === '音樂學系' && r.guests[0].plate === 'KLM-2468'; })()`)), ID);
  await shot('s03-form-done.jpg');

  // ---- my applications ----
  await click('#done a[href^="status.html"]'); await until(`!!document.getElementById('list')`);
  check('status: the new application is listed, waiting for the unit head, with its details open', (await count('#list .rec')) === 1 && (await text('#list .rec .tag')).includes('單位主管') && (await js(`document.querySelector('#list details').open`)) && (await text('#count')).includes('共 1 筆'));
  check('status: stored text is shown as text, not markup', (await count('#list .rec i')) === 0 && (await text('#list .rec h3')).includes('<i>碩士班</i>'));
  await setVal('#f-q', 'ut-demo-102');
  check('status: demo applications can be looked up but offer no actions', (await count('#list .rec')) === 1 && (await text('#list .rec')).includes('示範資料') && (await count('#list .rec .acts')) === 0);
  await setVal('#f-q', 'klm2468');
  check('status: lookup by plate without the dash finds own and demo applications', (await count('#list .rec')) === 2);
  await setVal('#f-q', 'zzz999');
  check('status: no match says so', (await text('#list')).includes('找不到'));
  await setVal('#f-q', '');

  // ---- reviewer's desk: the unit head returns it ----
  await go('review.html', '!!window.__rev');
  await click('[data-role="head"]');
  check('desk: the application reached the unit head\'s tray', await js(`__rev.queue('head').includes(${JSON.stringify(ID)})`));
  await js(`['UT-DEMO-104', 'UT-DEMO-105'].forEach((id) => UTP.store.decide(id, 'head', 'approve'))`); await sleep(100);
  await click('#btn-open'); await until(`!__rev.busy`);
  check('desk: it is the sheet in hand, shown as text', (await js(`__rev.current`)) === ID && (await count('#sheet i')) === 0);
  await click('#btn-return');
  check('desk: returning needs a reason', (await text('#err-note')) !== '' && (await js(`__rev.current`)) === ID);
  await setVal('#f-note', '第一輛車號請再確認'); await click('#btn-return'); await until(`!__rev.busy && !__rev.current`);
  check('desk: returned, and gone from the tray', await js(`(() => { const r = UTP.store.get(${JSON.stringify(ID)}); return r.returned && r.returned.reason === '第一輛車號請再確認' && !__rev.queue('head').includes(r.id); })()`));

  // ---- applicant fixes it and sends it again ----
  await go('status.html', `!!document.getElementById('list')`);
  check('status: shows it was returned, by whom and why, and offers to fix it', (await text('#list .rec .tag')).includes('已退回') && (await text('#list .rec .note.bad')).includes('單位主管退回') && (await text('#list .rec .note.bad')).includes('第一輛車號請再確認') && (await count('#list .chain .stop')) === 1 && (await count('#list a[href^="form.html?edit="]')) === 1);
  await shot('s04-status-returned.jpg');
  await click('#list a[href^="form.html?edit="]'); await until(`!!document.getElementById('appform')`);
  check('edit: the form opens filled in, with the reason on top', (await text('#title')).includes(ID) && (await text('#returned')).includes('第一輛車號請再確認') && (await js(`document.getElementById('f-unit').value`)) === '音樂學系' && (await js(`document.getElementById('g-0-plate').value`)) === 'KLM-2468' && (await js(`document.querySelector('input[name=campus]:checked').value`)) === '博愛校區' && !(await js(`document.getElementById('f-agree').checked`)));
  await setVal('#g-0-plate', 'klm-2469'); await click('#f-agree'); await click('#btn-submit');
  check('edit: sent again under the same number, back at the unit head', (await text('#done-id')) === ID && await js(`(() => { const r = UTP.store.get(${JSON.stringify(ID)}); return r.stage === 1 && !r.returned && r.guests[0].plate === 'KLM-2469' && r.log.at(-1).action === 'resubmit' && UTP.store.mine('music-office').length === 1; })()`));

  // ---- both desks pass it ----
  await go('review.html', '!!window.__rev');
  await click('#btn-open'); await until(`!__rev.busy`);
  check('desk: the resubmitted sheet says so and carries no seal from before', (await js(`__rev.current`)) === ID && (await text('#signs')).includes('修改後重送') && (await count('#signs .seal')) === 0);
  await click('#btn-approve'); await until(`!__rev.busy && !__rev.current`);
  await js(`['UT-DEMO-101', 'UT-DEMO-102', 'UT-DEMO-103', 'UT-DEMO-104', 'UT-DEMO-105'].forEach((id) => UTP.store.setLater(id))`);
  await click('[data-role="office"]'); await click('#btn-open'); await until(`!__rev.busy`);
  check('desk: 事務組 sees the unit head\'s seal', (await js(`__rev.current`)) === ID && (await count('#signs .seal')) === 1);
  await setVal('#f-note', '已建檔'); await click('#btn-approve'); await until(`!__rev.busy && !__rev.current`);
  await shot('s05-desk.jpg');
  await go('status.html', `!!document.getElementById('list')`);
  check('status: approved and filed, with the whole history, and nothing left to do', (await text('#list .rec .tag')).includes('已核准') && (await count('#list .chain li.done')) === 3 && (await count('#list .log li')) === 5 && (await text('#list .log')).includes('已建檔') && (await count('#list .rec .acts')) === 0);
  await shot('s06-status-done.jpg');

  // ---- a second application, withdrawn ----
  await go('form.html', `!!document.getElementById('appform')`);
  check('form: unit, name and email are remembered for the next application', (await js(`['unit', 'applicant', 'email'].map((k) => document.getElementById('f-' + k).value).join('|')`)) === '音樂學系|林助教|lin@utaipei.edu.tw');
  await js(`document.querySelector('input[name=campus][value="天母校區"]').click()`);
  await setVal('#f-date', MIN); await setVal('#f-event', '大師班'); await fillGuest(0, { plate: 'TPE-0002', name: '客席講師', phone: '0987654321', from: '09:00', to: '12:00' });
  await click('#f-agree'); await click('#btn-submit');
  const ID2 = await text('#done-id');
  await go('status.html', `!!document.getElementById('list')`);
  check('status: newest first, two applications, one still in sign-off', (await js(`[...document.querySelectorAll('#list .rec')].map((r) => r.dataset.id).join()`)) === `${ID2},${ID}` && (await text('#count')).includes('共 2 筆') && (await text('#count')).includes('1 筆簽核中'));
  await click(`[data-withdraw="${ID2}"]`);
  check('withdraw: asks first, and focus is on cancel', (await count('.confirm')) === 1 && (await js(`'withdrawNo' in document.activeElement.dataset`)) && (await js(`UTP.statusOf(UTP.store.get(${JSON.stringify(ID2)})).key`)) === 'head');
  await click('[data-withdraw-no]');
  check('withdraw: cancelling leaves it alone', (await count('.confirm')) === 0 && (await js(`document.activeElement.dataset.withdraw`)) === ID2);
  await click(`[data-withdraw="${ID2}"]`); await click('[data-withdraw-yes]');
  check('withdraw: marked as withdrawn and off the reviewer\'s desk', (await text(`[data-id="${ID2}"] .tag`)).includes('已撤回') && (await count(`[data-id="${ID2}"] .acts`)) === 0 && await js(`!UTP.store.queue('head').some((r) => r.id === ${JSON.stringify(ID2)})`));
  await go(`form.html?edit=${ID2}`);
  check('edit: a withdrawn application cannot be reopened', (await text('#app')).includes('無法修改') && (await count('#appform')) === 0);
  await go('form.html?edit=UT-DEMO-104');
  check('edit: someone else\'s application cannot be opened', (await text('#app')).includes('無法修改') && (await count('#appform')) === 0);

  // ---- phone ----
  await viewport(390, 800, true);
  for (const [page, ready, name] of [['form.html', `!!document.getElementById('appform')`, 's11-mobile-form.jpg'], ['status.html', `!!document.getElementById('list')`, 's12-mobile-status.jpg']]) {
    await go(page, ready);
    check(`mobile ${page}: no horizontal scroll`, await noSideScroll(), String(await js(`document.documentElement.scrollWidth`)));
    await shot(name);
  }
  check('mobile: the links fold behind a menu button that opens a panel within the screen, and Escape closes it', await js(`(() => { const b = document.querySelector('.navbtn'), m = document.querySelector('.sitenav'); if (getComputedStyle(b).display === 'none' || getComputedStyle(m).display !== 'none') return false; b.click(); const r = m.getBoundingClientRect(); const open = getComputedStyle(m).display !== 'none' && b.getAttribute('aria-expanded') === 'true' && r.right <= innerWidth && r.left >= 0 && m.textContent.includes('非學校官方') && [...m.querySelectorAll('a')].every((x) => x.getBoundingClientRect().height >= 44); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return open && getComputedStyle(m).display === 'none' && document.activeElement === b && b.getBoundingClientRect().width >= 40; })()`));
  await js(`document.querySelector('.navbtn').click()`); await sleep(250); await shot('s13-mobile-menu.jpg'); await js(`document.querySelector('.navbtn').click()`);

  // ---- signing out ----
  await viewport(1280, 860);
  await go('status.html', `!!document.getElementById('list')`);
  await click('[data-signout]'); await until(`!!document.getElementById('signin')`);
  check('sign out: the applications are hidden until someone signs in again', (await count('#list')) === 0 && (await js(`UTP.session.user()`)) === null && (await count('#navmenu .acct')) === 0);
  await setVal('#si-account', 'other-office'); await setVal('#si-password', 'x'); await click('#signin button[type=submit]');
  check('accounts: another account does not see these applications', (await count('#list .rec')) === 0 && (await text('#list')).includes('還沒有送出過申請'));
  await finish();
} catch (e) {
  await finish(e);
}
