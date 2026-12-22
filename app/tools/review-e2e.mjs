// End-to-end check of the reviewer's desk in headless Edge.
// usage: node tools/review-e2e.mjs [outDir]      → prints PASS/FAIL per check, writes screenshots to outDir
import fs from 'node:fs';
import path from 'node:path';
import { open, pageUrl, sleep } from './cdp.mjs';

const BASE = pageUrl('review.html');
const { OUT, results, check, send, js, until, shot, viewport, setVal, click, finish } = await open({ port: 9346, tag: 'review' });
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
  check('open: focus moves to the sheet, the desk behind is inert, and the header stays live with the role switch disabled', await js(`document.activeElement.id === 'sheet' && document.getElementById('stage').inert && !document.getElementById('topbar').inert && [...document.querySelectorAll('.roles [data-role]')].every((b) => b.disabled)`));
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
  check('header: this page is marked in the bar, the applicant side is one click away, and the role switch sits beside the links', await js(`(() => { const a = document.querySelector('#navmenu a[href="index.html"]'); return a.getBoundingClientRect().width > 0 && document.querySelector('#navmenu a[aria-current=page]').getAttribute('href') === 'review.html' && document.querySelector('.topbar .roles').getBoundingClientRect().width > 0; })()`));
  await shot('r09-linked.jpg');

  check('scene: the wall clock sits clear of the header', await js(`(() => { const c = document.querySelector('#world circle[r="54"]').getBoundingClientRect(), b = document.getElementById('topbar').getBoundingClientRect(); return c.top >= b.bottom; })()`), String(await js(`Math.round(document.querySelector('#world circle[r="54"]').getBoundingClientRect().top)`)));

  // ---- the office behind the desk ----
  check('view: the office wall and its window are behind the desk, with nothing to switch', await js(`!!document.querySelector('#world #win') && !document.querySelector('[data-bg]')`));

  // ---- search ----
  const ids = () => js(`[...document.querySelectorAll('#findlist .rec h3 .plate')].map((e) => e.textContent).join()`);
  await js(`localStorage.clear()`); await load();
  await mouse('#pc-hot'); await sleep(100);
  check('search: clicking the monitor lists every application, with the desk behind out of reach', (await ids()).split(',').length === 5 && await js(`document.activeElement.id === 'find-q' && document.getElementById('stage').inert`), await ids());
  await shot('r09b-search.jpg');
  await setVal('#find-q', 'klm2468');
  check('search: a plate typed without its dash', (await ids()) === 'UT-DEMO-102', await ids());
  await setVal('#find-q', '天母 研討會');
  check('search: several words must all match', (await ids()) === 'UT-DEMO-105', await ids());
  await setVal('#find-q', '<b>沒有</b>');
  check('search: nothing found is said in words', (await ids()) === '' && (await js(`document.getElementById('find-count').textContent`)) === '查無符合條件的申請');
  await click('#btn-find-clear'); await click('[data-status="head"]');
  check('search: filter by status, with counts on the buttons', (await ids()) === 'UT-DEMO-105,UT-DEMO-104' && (await js(`[...document.querySelectorAll('#find-status i')].map((e) => e.textContent).join()`)) === '5,2,3,0,0,0', await ids());
  check('search: an application on the other desk cannot be picked up from here', await js(`!document.querySelector('[data-take]')`));
  await click('#btn-find-clear'); const d103 = await js(`UTP.store.get('UT-DEMO-103').date`); await setVal('#find-date', d103);
  check('search: filter by event date', (await ids()) === 'UT-DEMO-103', await ids());
  await click('[data-take="UT-DEMO-103"]'); await idle();
  check('search: an application found can be picked up though it is not on top', (await js(`__rev.current`)) === 'UT-DEMO-103' && await js(`document.getElementById('finder').hidden`));
  await setVal('#f-note', '日期太趕'); await click('#btn-return'); await idle();
  await mouse('#pc-hot'); await sleep(100); await click('#btn-find-clear'); await click('[data-status="returned"]');
  check('record: a returned application shows its reason and who did what', (await ids()) === 'UT-DEMO-103' && await js(`(() => { const l = document.querySelector('#findlist .log'); return l.children.length === 3 && l.textContent.includes('送出申請') && l.textContent.includes('核章') && l.lastElementChild.textContent.includes('日期太趕'); })()`));
  await js(`document.querySelector('#findlist details').open = true`); await shot('r09c-record.jpg');
  await key('Escape', 'Escape', 27); await sleep(100);
  check('search: Esc closes it and focus returns to the monitor', await js(`document.getElementById('finder').hidden && document.activeElement.id === 'pc-hot' && !document.getElementById('stage').inert`));
  await key('Enter', 'Enter', 13); await sleep(100);
  check('search: Enter on the focused monitor opens it again, and does not pick up the top sheet', await js(`!document.getElementById('finder').hidden && __rev.current === null`));
  await key('Escape', 'Escape', 27); await sleep(100);

  // ---- CSV: export what the list shows, import a sheet of applications ----
  const tmp = fs.mkdtempSync(path.join(OUT, 'csv-'));                                  // downloads and the files to import live here and nowhere else
  try {
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: tmp });
    await js(`localStorage.clear()`); await load();
    check('csv: the monitor says, on its screen and to a screen reader, that it also imports and exports, and no button floats over the desk', await js(`(() => { const pc = document.getElementById('pc-hot'), l = pc.getAttribute('aria-label'); return ['查詢', '匯入', '匯出'].every((w) => l.includes(w)) && [...pc.querySelectorAll('text')].some((t) => t.textContent === '查詢／匯入匯出') && !document.getElementById('btn-find'); })()`));
    await mouse('#pc-hot'); await sleep(100);
    check('csv: the finder offers export, import and the template', await js(`['#btn-export', '#btn-import', '#btn-template'].every((s) => { const b = document.querySelector(s); return b && b.getBoundingClientRect().width > 0 && b.classList.contains('ghost'); })`));
    const HEAD = ['申請編號', '狀態', '申請帳號', '申請單位', '申請人', 'Email', '停車校區', '活動日期', '結束日期', '活動名稱', '車號', '姓名', '聯絡電話', '進入時間', '離開時間', '隔日離開', '申請時間', '退回原因'];
    const BASE = { 申請單位: '體育學系', 申請人: '王小明', Email: 'wang@utaipei.edu.tw', 停車校區: '博愛校區', 活動日期: '2099-01-05', 活動名稱: '匯入測試活動', 車號: 'IMP-1001', 姓名: '王委員', 聯絡電話: '0912345678', 進入時間: '09:00', 離開時間: '12:00' };
    const sheetText = (rows, head = HEAD) => '\uFEFF' + [head.join(','), ...rows.map((o) => head.map((h) => o[h] ?? '').join(','))].join('\r\n');
    const rowsOf = () => js(`UTP.csv.parse(__rev.lastExport.text).length - 1`);
    const label = () => js(`document.getElementById('btn-export').textContent`);
    await click('#btn-export');
    const ex = await rev(`__rev.lastExport`), cars = (list) => list.reduce((n, r) => n + r.guests.length, 0);
    const demos = await rev(`UTP.store.all()`);
    check('csv export: the file starts with a BOM and the header, and has a row per vehicle of every listed application', ex.text.startsWith('\uFEFF' + HEAD.join(',') + '\r\n') && /^臨時停車申請_\d{8}\.csv$/.test(ex.name) && (await rowsOf()) === cars(demos), `${ex.name} ${await rowsOf()} vs ${cars(demos)}`);
    check('csv export: the button counts the applications listed', (await label()) === '匯出 CSV（5 件）');
    check('csv export: rows follow the order of the list', (await js(`UTP.csv.parse(__rev.lastExport.text)[1][0] === document.querySelector('#findlist .rec .plate').textContent`)));
    await click('[data-status="head"]');
    await click('#btn-export');
    check('csv export: narrowing the filter changes the count and the rows', (await label()) === '匯出 CSV（2 件）' && (await rowsOf()) === 3 && (await js(`UTP.csv.parse(__rev.lastExport.text).slice(1).every((r) => r[1] === '等待單位主管核章')`)));
    await click('[data-status="returned"]');
    check('csv export: nothing listed, nothing to export', (await label()) === '匯出 CSV（0 件）' && await js(`document.getElementById('btn-export').disabled`));
    await click('#btn-find-clear');
    await click('#btn-template');
    check('csv template: just the header row', (await js(`__rev.lastExport.name`)) === '臨時停車申請_匯入範本.csv' && (await js(`UTP.csv.parse(__rev.lastExport.text).length`)) === 1);
    let got = []; for (let i = 0; i < 30 && got.length < 2; i++) { got = fs.readdirSync(tmp).filter((f) => !f.endsWith('.crdownload')); if (got.length < 2) await sleep(100); }
    check('csv download: both files really arrive, with the BOM in front', got.length === 2 && got.every((f) => fs.readFileSync(path.join(tmp, f)).subarray(0, 3).toString('hex') === 'efbbbf'), got.join());

    const store0 = await js(`UTP.store.all().length`), head0 = await rev(`__rev.queue('head')`);
    const picked = async (file) => {                                                   // the real file input, as a person choosing a file would use it
      const { result } = await send('Runtime.evaluate', { expression: `document.getElementById('find-file')` });
      await send('DOM.enable'); await send('DOM.setFileInputFiles', { files: [file], objectId: result.result.objectId });
      return until(`document.getElementById('find-io').textContent !== ''`);
    };
    const good = path.join(tmp, '匯入測試.csv'), thin = path.join(tmp, '缺欄位.csv');
    fs.writeFileSync(good, sheetText([BASE, { ...BASE, 車號: 'IMP-1002', 姓名: '李委員' }, { ...BASE, 活動名稱: '壞車號活動', 車號: 'AB' }, { ...BASE, 申請編號: 'UT-DEMO-101' }]));
    fs.writeFileSync(thin, sheetText([BASE], HEAD.filter((h) => h !== '車號')));
    await picked(good);
    const io = await js(`document.getElementById('find-io').textContent`);
    check('csv import: the preview counts what will be filed, skipped and refused, naming the row', io.includes('可匯入 1 件（2 輛車）') && io.includes('1 件的編號已存在，將略過') && io.includes('1 件資料有誤，將不匯入') && io.includes('第 4 列：') && io.includes('等待單位主管核章'), io);
    check('csv import: the file is only read: nothing is stored yet, and there is a go button', (await js(`UTP.store.all().length`)) === store0 && (await js(`document.getElementById('btn-import-go').textContent`)) === '匯入 1 件');
    await shot('r09d-import-preview.jpg');
    await click('#btn-import-cancel');
    check('csv import: cancel clears the preview and leaves the store alone', (await js(`document.getElementById('find-io').textContent`)) === '' && (await js(`UTP.store.all().length`)) === store0 && same(await rev(`__rev.queue('head')`), head0));
    await picked(good);
    check('csv import: the same file can be picked again', !!(await js(`document.getElementById('btn-import-go')`)));
    await key('Escape', 'Escape', 27); await sleep(100); await mouse('#pc-hot'); await sleep(100);
    check('csv import: closing the finder drops the pending import', (await js(`document.getElementById('find-io').textContent`)) === '');
    await picked(good); await click('#btn-import-go'); await sleep(100);
    const made = await js(`UTP.store.all().find((r) => r.imported)?.id`);
    check('csv import: the application is filed at the unit head’s desk, and nothing else changed', !!made && (await rev(`__rev.queue('head')`)).includes(made) && (await js(`UTP.store.all().length`)) === store0 + 1 && (await js(`UTP.store.get('UT-DEMO-101').guests.length`)) === 3);
    check('csv import: the result says how many were filed', (await js(`document.querySelector('#find-io .okline')?.textContent ?? ''`)).includes('已匯入 1 件（2 輛車）'));
    check('csv import: the list shows it with the CSV 匯入 tag', await js(`[...document.querySelectorAll('#findlist .rec')].some((a) => a.querySelector('.plate').textContent === ${JSON.stringify(made)} && a.querySelector('.tag.muted')?.textContent === 'CSV 匯入')`));
    await shot('r09e-import-done.jpg');
    await picked(thin);
    check('csv import: a file with a column missing is refused by name, with no go button', await js(`(() => { const n = document.querySelector('#find-io .note.bad'); return !!n && n.textContent.includes('車號') && n.textContent.includes('缺欄位.csv') && !document.getElementById('btn-import-go'); })()`));
    await click('#btn-import-cancel');
    await key('Escape', 'Escape', 27); await sleep(100);
    await click('[data-role="head"]'); await mouse('#pc-hot'); await sleep(100);
    await click(`[data-take="${made}"]`); await idle();
    check('csv import: on the sheet the tag says CSV 匯入, not 來自申請端', (await js(`__rev.current`)) === made && (await js(`document.querySelector('#sheet .docno').textContent`)).includes('CSV 匯入') && !(await js(`document.querySelector('#sheet .docno').textContent`)).includes('來自申請端'));
    await key('Escape', 'Escape', 27); await idle();
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  // ---- phone ----
  await js(`localStorage.clear()`);
  await viewport(390, 844, true);
  await load();
  check('mobile: no horizontal scroll', await js(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));
  const tr = await js(`['#in-hot polygon:nth-of-type(2)', '#out-hot polygon:nth-of-type(2)'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.width)]; })`);
  check('mobile: both trays are on screen, below the intro card, and big enough to tap', tr.every((r) => r[0] >= 0 && r[1] <= 390 && r[3] >= 120) && tr[0][2] > (await js(`document.getElementById('intro').getBoundingClientRect().bottom`)), JSON.stringify(tr));
  await shot('r10-mobile-desk.jpg');
  check('mobile: the monitor is on screen, below the intro card, and big enough to tap', await js(`(() => { const r = document.getElementById('pc-hot').getBoundingClientRect(); return r.left >= 0 && r.right <= 390 && r.width >= 120 && r.top > document.getElementById('intro').getBoundingClientRect().bottom; })()`));
  await mouse('#pc-hot'); await sleep(100);
  check('mobile: search opens from the monitor and fits the width', await js(`(() => { const v = document.getElementById('finder'); return !v.hidden && v.scrollWidth <= v.clientWidth + 1; })()`));
  check('mobile: the export, import and template buttons fit inside the width', await js(`[...document.querySelectorAll('.ioacts .btn')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= 390 && r.width > 0; })`));
  await shot('r10b-mobile-search.jpg'); await key('Escape', 'Escape', 27); await sleep(100);
  const [tx, ty] = await js(`(() => { const r = document.querySelector('#in-hot .sheets').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await idle(); await sleep(200);
  check('mobile: tapping the stack opens the top application', (await js(`__rev.current`)) === 'UT-DEMO-101');
  check('mobile: the sheet starts at its top edge, just under the bar', await js(`(() => { const t = document.getElementById('sheet').getBoundingClientRect().top; return t >= 52 && t < 90 && document.getElementById('review').scrollTop === 0; })()`), String(await js(`document.getElementById('sheet').getBoundingClientRect().top`)));
  check('mobile: sheet and panel fit the width, no sideways scroll inside', await js(`(() => { const v = document.getElementById('review'); return v.scrollWidth <= v.clientWidth + 1 && document.getElementById('sheet').getBoundingClientRect().right <= 390 && document.querySelector('.pbody').getBoundingClientRect().right <= 390; })()`));
  const BAR = `(() => { const d = document.querySelector('.decide').getBoundingClientRect(); return Math.abs(d.bottom - innerHeight) < 1 && d.height < 130 && ['btn-approve', 'btn-return', 'btn-later', 'btn-back'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.left >= 0 && r.right <= 390 && r.top >= d.top && r.bottom <= innerHeight && r.height >= 32; }); })()`;
  check('mobile: the decision bar is at the foot of the window before any scrolling, every button inside it', await js(BAR));
  await shot('r11-mobile-reading.jpg');
  await js(`document.getElementById('review').scrollTo(0, 1e5)`); await sleep(200); await shot('r12-mobile-panel.jpg');
  check('mobile: the bar is still at the foot with the sheet scrolled to its end', await js(BAR));
  await click('#btn-approve'); await idle();
  check('mobile: signing from the bar files the application', same(await rev(`__rev.processed()`), ['UT-DEMO-101']) && (await js(`__rev.current`)) === null);

  await finish();
} catch (e) {
  await finish(e);
}
