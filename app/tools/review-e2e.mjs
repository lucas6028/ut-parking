// End-to-end check of the reviewer's desk in headless Edge.
// usage: node tools/review-e2e.mjs [outDir]      → prints PASS/FAIL per check, writes screenshots to outDir
import { open, pageUrl, sleep } from './cdp.mjs';

const BASE = pageUrl('review.html');
const { results, check, send, js, until, shot, viewport, setVal, click, finish } = await open({ port: 9346, tag: 'review' });
const load = async () => { await send('Page.navigate', { url: BASE }); await until(`document.readyState === 'complete' && !!window.__rev`); await sleep(300); };
const key = async (k, code, vk) => { for (const t of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key: k, code, windowsVirtualKeyCode: vk }); };
// a real mouse click in the middle of an element, so hit-testing through the overlays is part of the check
const mouse = async (sel) => {
  const [x, y] = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
};
const idle = () => until(`!__rev.busy`, 6000);
const rev = (expr) => js(`JSON.stringify(${expr})`).then((s) => s === undefined ? undefined : JSON.parse(s));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  await load();

  // ---- the desk as found ----
  check('boot: seated as 事務組, three waiting, oldest on top', (await js(`__rev.role`)) === 'office' && same(await rev(`__rev.queue()`), ['UT-DEMO-101', 'UT-DEMO-102', 'UT-DEMO-103']), JSON.stringify(await rev(`__rev.queue()`)));
  check('boot: the unit head has two of their own', same(await rev(`__rev.queue('head')`), ['UT-DEMO-104', 'UT-DEMO-105']));
  check('boot: tray labels and paper match the counts', await js(`document.querySelector('#in-hot text').textContent === '待審 3 件' && document.querySelectorAll('#in-hot .sheets > polygon[stroke-width="1"][fill="#fffdf7"]').length === 3 && document.querySelector('#out-hot text').textContent === '已處理 0 件'`));
  check('boot: nothing is open', await js(`document.getElementById('review').hidden && document.getElementById('outbox').hidden`));
  check('checks: clean application passes all', (await rev(`__rev.checks('UT-DEMO-101')`)).every((c) => c.ok));
  const c102 = await rev(`__rev.checks('UT-DEMO-102')`);
  check('checks: bad format, duplicate plate and reversed time are each caught', c102.filter((c) => !c.ok).length === 3, c102.filter((c) => !c.ok).map((c) => c.text).join(' / '));
  const c103 = await rev(`__rev.checks('UT-DEMO-103')`);
  check('checks: filing less than 2 working days ahead is caught', c103.some((c) => !c.ok && c.key === 'date') && c103.filter((c) => !c.ok).length === 1, c103.map((c) => c.text).join(' / '));
  check('checks: lead days skip weekends (Fri → next Tue = 2, Sat → next Tue = 1)', (await js(`__rev.leadDays('2026-12-04T10:00:00', '2026-12-08')`)) === 2 && (await js(`__rev.leadDays('2026-12-05T10:00:00', '2026-12-08')`)) === 1);
  await shot('r01-desk.jpg');

  // ---- pick up, put back ----
  await mouse('#in-hot .sheets'); await idle();
  check('open: a mouse click on the stack brings up the top application', (await js(`__rev.current`)) === 'UT-DEMO-101' && !(await js(`document.getElementById('review').hidden`)) && (await js(`document.getElementById('paper-id').textContent`)) === 'UT-DEMO-101');
  check('open: focus moves to the sheet and the desk behind is inert', await js(`document.activeElement.id === 'sheet' && document.getElementById('stage').inert && document.getElementById('topbar').inert`));
  check('open: the stack shows one sheet fewer while it is in hand', await js(`document.querySelectorAll('#in-hot .sheets > polygon[stroke-width="1"][fill="#fffdf7"]').length === 2`));
  check('open: sheet sits fully inside the window beside the panel', await js(`(() => { const s = document.getElementById('sheet').getBoundingClientRect(), p = document.getElementById('panel').getBoundingClientRect(); return s.left >= 0 && p.right <= innerWidth && s.right <= p.left; })()`));
  await sleep(200); await shot('r02-reading.jpg');
  await key('Escape', 'Escape', 27); await idle();
  check('esc: sheet goes back on the stack, focus returns to it, nothing recorded', (await js(`__rev.current`)) === null && (await js(`document.getElementById('review').hidden && document.activeElement.id === 'in-hot' && !document.getElementById('stage').inert`)) && (await rev(`__rev.queue()`)).length === 3 && (await rev(`__rev.processed()`)).length === 0);

  // ---- later: to the bottom of the stack ----
  await key('Enter', 'Enter', 13); await idle();
  check('keyboard: Enter on the focused stack opens it', (await js(`__rev.current`)) === 'UT-DEMO-101');
  await click('#btn-later'); await idle();
  check('later: application moves to the bottom of the stack', same(await rev(`__rev.queue()`), ['UT-DEMO-102', 'UT-DEMO-103', 'UT-DEMO-101']), JSON.stringify(await rev(`__rev.queue()`)));

  // ---- return needs a reason ----
  await click('#btn-open'); await idle();
  check('flags: the three problems are marked on the sheet itself', (await js(`__rev.current`)) === 'UT-DEMO-102' && (await js(`document.querySelectorAll('#sheet td.flag').length`)) === 4, String(await js(`document.querySelectorAll('#sheet td.flag').length`)));
  await sleep(200); await shot('r03-flagged.jpg');
  await click('#btn-return'); await sleep(150);
  check('return: refused without a reason, focus in the note field', (await js(`__rev.current`)) === 'UT-DEMO-102' && (await js(`document.activeElement.id === 'f-note' && document.getElementById('err-note').textContent !== '' && document.getElementById('f-note').getAttribute('aria-invalid') === 'true'`)) && !(await rev(`__rev.record('UT-DEMO-102')`)).returned);
  await click('#panel .chips button'); 
  check('return: a suggested reason fills the note', (await js(`document.getElementById('f-note').value`)).includes('AB-12') && (await js(`document.getElementById('err-note').textContent`)) === '');
  await click('#btn-return'); await sleep(600); await shot('r04-returned-stamp.jpg'); await idle();
  const r102 = await rev(`__rev.record('UT-DEMO-102')`);
  check('return: recorded with the reason, leaves the queue, lands in the processed tray', r102.returned?.reason.includes('AB-12') && r102.stage === 2 && same(await rev(`__rev.queue()`), ['UT-DEMO-103', 'UT-DEMO-101']) && same(await rev(`__rev.processed()`), ['UT-DEMO-102']));
  check('return: focus is back on the stack for the next one', await js(`document.activeElement.id === 'in-hot' && document.getElementById('review').hidden`));

  // ---- approve ----
  await key('Enter', 'Enter', 13); await idle();
  await js(`(() => { const t = document.getElementById('f-note'); t.value = '主管已電話確認'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await click('#btn-approve'); await sleep(600);
  check('approve: the seal lands in the 事務組 box with the note', await js(`(() => { const b = document.querySelectorAll('#signs > div')[2]; return !!b.querySelector('.seal') && b.textContent.includes('已建檔') && b.textContent.includes('主管已電話確認'); })()`));
  await shot('r05-approved-stamp.jpg'); await idle();
  check('approve: stage 3, out of the queue', (await rev(`__rev.record('UT-DEMO-103')`)).stage === 3 && same(await rev(`__rev.queue()`), ['UT-DEMO-101']));
  check('approve: the plate moves from pending to let-through on the monitor', (await js(`[...document.querySelectorAll('#scene .filed')].map((g) => g.textContent).join(' ')`)).includes('RST-1357') && !(await js(`[...document.querySelectorAll('#scene .pending')].map((g) => g.textContent).join(' ')`)).includes('RST-1357'));
  await key('Enter', 'Enter', 13); await idle();
  check('later is disabled when it is the only one left', await js(`document.getElementById('btn-later').disabled`));
  await click('#btn-approve'); await idle();
  check('empty: queue done, stack inactive, intro offers the other role', (await rev(`__rev.queue()`)).length === 0 && (await js(`document.getElementById('in-hot').getAttribute('aria-disabled') === 'true' && !!document.getElementById('btn-switch') && document.querySelector('#out-hot text').textContent === '已處理 3 件'`)));
  await sleep(200); await shot('r06-empty.jpg');
  await key('Enter', 'Enter', 13); await sleep(200);
  check('empty: Enter and clicking the empty tray open nothing', (await js(`__rev.current`)) === null && (await js(`document.getElementById('review').hidden`)));

  // ---- processed tray, undo ----
  await mouse('#out-hot .sheets'); await sleep(200);
  check('outbox: a click on the right tray lists the three decisions, newest first', (await js(`!document.getElementById('outbox').hidden && [...document.querySelectorAll('#outlist .rec .plate:first-child')].map(e => e.textContent).join()`)) === 'UT-DEMO-101,UT-DEMO-103,UT-DEMO-102');
  await shot('r07-outbox.jpg');
  check('outbox: buttons keep their own colours', await js(`getComputedStyle(document.getElementById('btn-out-close')).color === 'rgb(255, 255, 255)' && getComputedStyle(document.querySelector('[data-undo]')).color === 'rgb(1, 56, 147)'`));
  await click('[data-undo="UT-DEMO-101"]'); await sleep(100);
  check('undo: decision withdrawn, application is waiting again', (await rev(`__rev.record('UT-DEMO-101')`)).stage === 2 && same(await rev(`__rev.queue()`), ['UT-DEMO-101']) && (await js(`document.querySelectorAll('#outlist .rec').length`)) === 2);
  await key('Escape', 'Escape', 27); await sleep(100);
  check('outbox: Esc closes it and returns focus to the tray', await js(`document.getElementById('outbox').hidden && document.activeElement.id === 'out-hot'`));

  // ---- an application sent from the applicant page travels through both desks ----
  await js(`(() => { const s = JSON.parse(localStorage.getItem('utp-site-v1')); s.records = [{ id: 'UT-TEST-001', createdAt: new Date(Date.now() - 400 * 36e5).toISOString(), unit: '測試單位', applicant: '測試', email: 't@example.edu', campus: '博愛校區', date: '2099-01-05', event: '<b>測試</b>活動', guests: [{ plate: 'ZZZ-9999', name: '測試', phone: '0900000000', from: '09:00', to: '10:00' }], stage: 1 }, { broken: true }]; localStorage.setItem('utp-site-v1', JSON.stringify(s)); })()`);
  await load();
  check('reload: decisions and role survive, malformed stored records are ignored', same(await rev(`__rev.queue()`), ['UT-DEMO-101']) && same(await rev(`__rev.processed()`), ['UT-DEMO-103', 'UT-DEMO-102']));
  await click('[data-role="head"]');
  check('role: switching to the unit head changes the desk', (await js(`__rev.role`)) === 'head' && same(await rev(`__rev.queue()`), ['UT-TEST-001', 'UT-DEMO-104', 'UT-DEMO-105']) && (await js(`document.querySelector('[data-role=head]').getAttribute('aria-pressed')`)) === 'true' && (await js(`document.querySelector('#scene').textContent`)).includes('申請單位主管'));
  await shot('r08-head-desk.jpg');
  await click('#btn-open'); await idle();
  check('escape: stored text is shown as text, not markup', (await js(`document.querySelectorAll('#sheet b').length`)) === 0 && (await js(`document.getElementById('sheet').textContent`)).includes('<b>測試</b>活動'));
  await click('#btn-approve'); await idle();
  check('head approves: the shared record moves to stage 2', (await js(`UTP.store.get('UT-TEST-001').stage`)) === 2 && same(await rev(`__rev.queue('office')`), ['UT-TEST-001', 'UT-DEMO-101']));
  await click('[data-role="office"]'); await click('#btn-open'); await idle();
  check('office sees the head’s seal on it', (await js(`__rev.current`)) === 'UT-TEST-001' && (await js(`!!document.querySelectorAll('#signs > div')[1].querySelector('.seal')`)));
  await click('#btn-approve'); await idle();
  check('office files it: the shared record reaches stage 3', (await js(`UTP.store.get('UT-TEST-001').stage`)) === 3);
  await click('[data-role="head"]'); await mouse('#out-hot .sheets'); await sleep(200);
  check('undo is not offered once the next desk has acted', (await js(`document.querySelectorAll('#outlist [data-undo]').length`)) === 0 && (await js(`document.querySelectorAll('#outlist .rec').length`)) === 1);
  await click('#btn-reset'); await sleep(100);
  check('reset: demo decisions cleared', same(await rev(`__rev.queue('office')`), ['UT-DEMO-101', 'UT-DEMO-102', 'UT-DEMO-103']) && (await js(`document.getElementById('outbox').hidden`)));

  // ---- arriving from the applicant's "sent" card ----
  await js(`(() => { const s = JSON.parse(localStorage.getItem('utp-site-v1')); s.records = [{ id: 'UT-TEST-002', createdAt: new Date().toISOString(), unit: '測試單位', applicant: '測試', email: 't@example.edu', campus: '博愛校區', date: '2099-01-06', event: '剛送出的申請', guests: [{ plate: 'YYY-8888', name: '測試', phone: '0900000000', from: '09:00', to: '10:00' }], stage: 1 }]; s.role = 'office'; localStorage.setItem('utp-site-v1', JSON.stringify(s)); })()`);
  await send('Page.navigate', { url: BASE + '?id=UT-TEST-002' }); await until(`document.readyState === 'complete' && !!window.__rev`); await sleep(300);
  check('linked application: the desk opens on the right reviewer with that application on top, though it is the newest', (await js(`__rev.role`)) === 'head' && same(await rev(`__rev.queue()`), ['UT-TEST-002', 'UT-DEMO-104', 'UT-DEMO-105']));
  await click('#btn-open'); await idle();
  check('linked application: it is the sheet that comes up', (await js(`__rev.current`)) === 'UT-TEST-002');
  await key('Escape', 'Escape', 27); await idle();
  check('header: this page is marked in the bar, the applicant side is one click away, and the role switch sits beside the links', await js(`(() => { const a = document.querySelector('#navmenu a[href="apply.html"]'); return a.getBoundingClientRect().width > 0 && document.querySelector('#navmenu a[aria-current=page]').getAttribute('href') === 'review.html' && document.querySelector('.topbar .roles').getBoundingClientRect().width > 0; })()`));
  await shot('r09-linked.jpg');

  check('scene: the wall clock sits clear of the header', await js(`(() => { const c = document.querySelector('#world circle[r="54"]').getBoundingClientRect(), b = document.getElementById('topbar').getBoundingClientRect(); return c.top >= b.bottom; })()`), String(await js(`Math.round(document.querySelector('#world circle[r="54"]').getBoundingClientRect().top)`)));

  // ---- the view behind the desk ----
  const view = () => js(`[__rev.bg, document.querySelector('#views [aria-pressed=true]').dataset.bg, document.querySelectorAll('#world path[fill="#3a302c"]').length, document.querySelectorAll('#world path[fill="#8a6a45"]').length, !!document.querySelector('#in-hot'), document.querySelectorAll('#world linearGradient').length, !!document.querySelector('#world #win')].join('/')`);
  check('view: the campus is behind the desk to begin with: the office wall and its window onto the university', (await view()) === 'campus/campus/0/0/true/0/true', await view());
  await shot('r09a-campus.jpg');
  await mouse('#views [data-bg="bali"]');
  check('view: the switch at the bottom right changes it to Bali, with its three meru (3 + 7 + 5 roofs), and the desk is rebuilt', (await view()) === 'bali/bali/15/0/true/2/false', await view());
  await shot('r09b-bali.jpg');
  await mouse('#views [data-bg="maldives"]');
  check('view: the switch at the bottom right and on to the Maldives, with four water villas', (await view()) === 'maldives/maldives/0/4/true/2/false', await view());
  await shot('r09c-maldives.jpg');
  await load();
  check('view: the choice is remembered after a reload', (await view()) === 'maldives/maldives/0/4/true/2/false', await view());
  await mouse('#in-hot'); await idle();
  check('view: the switch is out of reach while a sheet is in hand', await js(`document.getElementById('views').inert && !!__rev.current`));
  await key('Escape', 'Escape', 27); await idle();
  await mouse('#views [data-bg="campus"]');
  check('view: and back to the campus', (await view()) === 'campus/campus/0/0/true/0/true', await view());

  // ---- parking spaces ----
  await js(`localStorage.clear()`); await load();
  const cap = () => rev(`__rev.capacity()`);
  const setCap = (i, v) => js(`(() => { const el = document.getElementById('cap-${i}'); el.focus(); el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('spots: the desk card shows each campus total', (await js(`document.querySelector('.spotline').textContent`)).includes('博愛 20 格') && same(await cap(), { '博愛校區': 20, '天母校區': 30 }), await js(`document.querySelector('.spotline').textContent`));
  await mouse('#btn-spots');
  check('spots: the sheet opens with the heading focused and the desk out of reach', await js(`!document.getElementById('spots').hidden && document.activeElement.id === 'spots-title' && document.getElementById('stage').inert`));
  check('spots: every day with cars is listed, demo cars still being signed off', (await js(`document.querySelectorAll('table.spots tbody tr').length`)) === 5 && (await js(`document.querySelector('table.spots').textContent`)).includes('審核中 3 輛'), await js(`document.querySelector('table.spots').textContent`));
  await shot('r13-spots.jpg');
  await mouse('#cap-0-down');
  check('spots: − takes one space off and keeps the focus on the button', (await cap())['博愛校區'] === 19 && await js(`document.getElementById('cap-0').value === '19' && document.activeElement.id === 'cap-0-down'`));
  await setCap(0, 2);
  check('spots: typing a total stores it, and a day that would overflow once approved is marked', (await cap())['博愛校區'] === 2 && (await js(`document.querySelectorAll('table.spots td.warn').length`)) === 1);
  await setCap(0, -5);
  check('spots: a number that is not a count is refused with a message', (await cap())['博愛校區'] === 2 && (await js(`document.getElementById('spots-err').textContent`)).length > 0 && await js(`document.getElementById('cap-0').value === '2'`));
  const c102s = (await rev(`__rev.checks('UT-DEMO-102')`)).find((c) => c.key === 'spots');
  check('spots: the application that no longer fits is flagged for the reviewer', c102s && !c102s.ok, c102s && c102s.text);
  await shot('r14-spots-tight.jpg');
  await key('Escape', 'Escape', 27);
  check('spots: Escape closes it and the desk card shows the new total', await js(`document.getElementById('spots').hidden && !document.getElementById('stage').inert && document.querySelector('.spotline').textContent.includes('博愛 2 格')`));
  await load();
  check('spots: the total is remembered after a reload', (await cap())['博愛校區'] === 2);
  await mouse('#topbar [data-role="head"]'); await mouse('#btn-spots');
  check('spots: the unit head can look but not change', await js(`[...document.querySelectorAll('#spots input, #spots .stepper button')].every((el) => el.disabled)`));
  await mouse('#btn-spots-close');

  // ---- phone ----
  await js(`localStorage.clear()`);
  await viewport(390, 844, true);
  await load();
  check('mobile: no horizontal scroll', await js(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));
  const tr = await js(`['#in-hot polygon:nth-of-type(2)', '#out-hot polygon:nth-of-type(2)'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.width)]; })`);
  check('mobile: both trays are on screen, below the intro card, and big enough to tap', tr.every((r) => r[0] >= 0 && r[1] <= 390 && r[3] >= 120) && tr[0][2] > (await js(`document.getElementById('intro').getBoundingClientRect().bottom`)), JSON.stringify(tr));
  await shot('r10-mobile-desk.jpg');
  const [tx, ty] = await js(`(() => { const r = document.querySelector('#in-hot .sheets').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await idle(); await sleep(200);
  check('mobile: tapping the stack opens the top application', (await js(`__rev.current`)) === 'UT-DEMO-101');
  check('mobile: the sheet starts at its top edge, just under the bar', await js(`(() => { const t = document.getElementById('sheet').getBoundingClientRect().top; return t >= 52 && t < 90 && document.getElementById('review').scrollTop === 0; })()`), String(await js(`document.getElementById('sheet').getBoundingClientRect().top`)));
  check('mobile: sheet and panel fit the width, no sideways scroll inside', await js(`(() => { const v = document.getElementById('review'); return v.scrollWidth <= v.clientWidth + 1 && document.getElementById('sheet').getBoundingClientRect().right <= 390 && document.getElementById('panel').getBoundingClientRect().right <= 390; })()`));
  await shot('r11-mobile-reading.jpg');
  await js(`document.getElementById('review').scrollTo(0, 1e5)`); await sleep(200); await shot('r12-mobile-panel.jpg');

  await finish();
} catch (e) {
  await finish(e);
}
