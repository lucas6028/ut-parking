// End-to-end check of visitor.html in headless Edge over the DevTools protocol (no extra packages).
// usage: node tools/visitor_e2e.mjs <pageUrl> <outDir>
//   dev server:   npx vite --port 5174            → node tools/visitor_e2e.mjs http://localhost:5174/visitor.html shots/e2e
//   built bundle: npx vite build && npx vite preview --port 5176
//                 → node tools/visitor_e2e.mjs http://localhost:5176/visitor.html shots/e2e
// Prints PASS/FAIL per check and writes screenshots to <outDir>. The 3D steps drive the preview through
// window.__visitorPreview._debug.sim(), so they do not depend on frame rate. If this machine's GPU refuses
// WebGL in headless mode, add '--use-angle=swiftshader' to the Edge arguments (slow but works).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] || 'http://localhost:5174/visitor.html';
const OUT = process.argv[3] || './out';
fs.mkdirSync(OUT, { recursive: true });
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;
const prof = path.join(OUT, 'profile');
const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--window-size=1280,860',
  '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); };

let ws, id = 0;
const pending = new Map();
const problems = [];
async function connect() {
  let list;
  for (let i = 0; i < 80 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(250); } }
  const page = list.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) problems.push(`console.${d.params.type}: ` + d.params.args.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') problems.push('log: ' + d.params.entry.text + ' ' + (d.params.entry.url || ''));
  };
}
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(expr.slice(0, 80) + ' → ' + JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result?.result?.value;
}
async function until(expr, ms = 20000, step = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await js(expr)) return true; await sleep(step); }
  return false;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64'));
}
async function viewport(w, h, mobile = false) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }); }
async function scheme(dark) { await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }); }
async function load() {
  await send('Page.navigate', { url: BASE });
  await until(`document.readyState === 'complete' && !!document.getElementById('submitBtn')`);
  await js(`document.fonts ? document.fonts.ready.then(() => true) : true`);
  await sleep(300);
}
const setField = (idName, v) => js(`(() => { const el = document.getElementById(${JSON.stringify(idName)}); el.focus(); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.blur(); return el.value; })()`);
const noHScroll = `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`;

try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  // ---------- desktop, light, fresh state
  await viewport(1280, 860); await scheme(false);
  await load();
  await js(`localStorage.clear(); true`); await load();
  await shot('d1_initial_light.jpg');
  check('desktop no horizontal scroll', await js(noHScroll));
  check('form shown, progress hidden on first visit', await js(`!document.getElementById('formCard').hidden && document.getElementById('progressCard').hidden`));
  const steps = await js(`[...document.querySelectorAll('#guideSteps li')].length`);
  check('guide lists 5 route steps before applying', steps === 5, String(steps));

  // ---------- invalid submit
  await setField('plate', 'ab 12');
  await js(`document.getElementById('submitBtn').click(); true`);
  await sleep(200);
  check('invalid submit shows error summary', await js(`!document.getElementById('errSummary').hidden`));
  check('plate marked aria-invalid', await js(`document.getElementById('plate').getAttribute('aria-invalid') === 'true'`));
  check('status still draft after invalid submit', await js(`document.getElementById('progressCard').hidden`));
  await shot('d2_errors.jpg');

  // ---------- valid submit (full-width / lowercase plate gets normalised)
  await setField('plate', 'ａｂｃ１２３４');
  const norm = await js(`document.getElementById('plate').value`);
  check('plate normalised on blur', norm === 'ABC-1234', norm);
  await setField('plate2', 'abc-1234');
  await setField('name', '陳小華');
  await setField('phone', '0912345678');
  await js(`(() => { const c = document.getElementById('agree'); if (!c.checked) c.click(); return c.checked; })()`);
  await js(`document.getElementById('submitBtn').click(); true`);
  await sleep(300);
  check('valid submit shows 審核進度', await js(`!document.getElementById('progressCard').hidden && document.getElementById('formCard').hidden`));
  const pill = await js(`document.getElementById('statusPill').textContent`);
  check('status pill is 待主辦單位彙整', pill.includes('待主辦單位彙整'), pill);
  const gateNote = await js(`document.getElementById('gateNote').textContent`);
  check('gate note says not yet registered', gateNote.includes('建檔完成前'), gateNote);
  await shot('d3_submitted.jpg');
  const stored = await js(`localStorage.getItem('utp-visitor-demo-v1') || ''`);
  check('state persisted', stored.includes('ABC-1234'));

  // ---------- 3D preview while pending: stops at the gate, arm down
  await js(`(document.getElementById('openPreviewBtn').focus(), document.getElementById('openPreviewBtn').click(), true)`);
  const loaded = await until(`!!window.__visitorPreview`, 240000, 1000);
  check('3D preview loads', loaded);
  if (loaded) {
    await js(`window.__visitorPreview.pause(); true`);
    await js(`document.querySelectorAll('#previewSteps button')[3].click(); true`);
    await js(`(() => { const p = window.__visitorPreview; p.play(); for (let i = 0; i < 400 && p._debug.phase !== 'blocked'; i++) p._debug.sim(0.1); p._debug.render(); return p._debug.phase; })()`);
    await sleep(500);
    const card = await js(`document.getElementById('gateCard').textContent`);
    check('pending: gate card says no record, arm stays down', card.includes('查無建檔資料') && (await js(`window.__visitorPreview._debug.armOpen`)) < 0.05, card.slice(0, 60));
    check('pending: playback paused at the gate', !(await js(`window.__visitorPreview.playing`)));
    await js(`window.__visitorPreview._debug.render(); true`);
    await shot('d4_preview_gate_closed.jpg');
    // close, register through the demo controls, reopen
    await js(`document.getElementById('closePreviewBtn').click(); true`);
    check('dialog closed and focus returned', await js(`document.getElementById('previewDialog').hidden && document.activeElement === document.getElementById('openPreviewBtn')`));
    for (let i = 0; i < 3; i++) await js(`document.getElementById('advanceBtn').click(); true`);
    const pill2 = await js(`document.getElementById('statusPill').textContent`);
    check('after 3 demo steps status is 已建檔', pill2.includes('已建檔'), pill2);
    await shot('d5_registered.jpg');
    await js(`(document.getElementById('openPreviewBtn').focus(), document.getElementById('openPreviewBtn').click(), true)`);
    await sleep(300);
    check('reopen after status change resets the gate card', (await js(`document.getElementById('gateCard').textContent`)) === '');
    await js(`document.querySelectorAll('#previewSteps button')[3].click(); true`);
    await js(`(() => { const p = window.__visitorPreview; p.play(); for (let i = 0; i < 400 && !(p._debug.armOpen > 0.95); i++) p._debug.sim(0.1); p._debug.render(); return p._debug.armOpen; })()`);
    await sleep(300);
    const card2 = await js(`document.getElementById('gateCard').textContent`);
    check('registered: gate opens', card2.includes('已建檔，柵欄開啟'), card2.slice(0, 60));
    await js(`window.__visitorPreview._debug.render(); true`);
    await shot('d6_preview_gate_open.jpg');
    await js(`(() => { const p = window.__visitorPreview; for (let i = 0; i < 1200 && p.playing; i++) p._debug.sim(0.1); p._debug.render(); return true; })()`);
    await sleep(300);
    check('registered: arrives and onEnd shown', (await js(`document.getElementById('gateCard').textContent`)).includes('已抵達停車場'));
    check('play button offers 重新播放', (await js(`document.getElementById('playBtn').textContent`)) === '重新播放');
    await js(`document.getElementById('viewBtn').click(); true`);
    await js(`(() => { const p = window.__visitorPreview; for (let i = 0; i < 20; i++) p._debug.sim(0.1); p._debug.render(); return true; })()`);
    await sleep(1500);
    await js(`window.__visitorPreview._debug.render(); true`);
    await shot('d7_preview_overview.jpg');
    await js(`document.getElementById('closePreviewBtn').click(); true`);
  }

  // ---------- dark mode, desktop
  await scheme(true); await sleep(300);
  await shot('d8_registered_dark.jpg');
  await scheme(false);

  // ---------- phone width
  await viewport(390, 844, true); await load(); await sleep(300);
  check('phone no horizontal scroll (registered state)', await js(noHScroll), String(await js(`document.documentElement.scrollWidth`)));
  await shot('m1_registered.jpg');
  await js(`document.getElementById('withdrawBtn').click(); true`);
  check('withdraw asks inline first', await js(`!document.getElementById('withdrawConfirm').hidden && !document.getElementById('progressCard').hidden`));
  await js(`document.getElementById('withdrawYes').click(); true`);
  check('withdraw returns to the form with values kept', await js(`!document.getElementById('formCard').hidden && document.getElementById('plate').value === 'ABC-1234'`));
  check('phone no horizontal scroll (form)', await js(noHScroll));
  await shot('m2_form.jpg');
  await scheme(true); await sleep(300); await shot('m3_form_dark.jpg'); await scheme(false);
  await js(`(document.getElementById('openPreviewBtn').focus(), document.getElementById('openPreviewBtn').click(), true)`);
  await until(`!!window.__visitorPreview`, 240000, 1000);
  await sleep(1000);
  check('phone dialog no horizontal scroll', await js(noHScroll));
  await js(`window.__visitorPreview && window.__visitorPreview._debug.render(); true`);
  await shot('m4_preview.jpg');
} catch (e) {
  check('script ran to the end', false, e.message);
} finally {
  const uniq = [...new Set(problems)].filter((p) => !p.includes('favicon.ico'));
  check('no console errors or warnings', uniq.length === 0, uniq.slice(0, 6).join(' | '));
  console.log(results.join('\n'));
  try { ws?.close(); } catch {}
  proc.kill();
}
