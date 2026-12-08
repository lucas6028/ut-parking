// End-to-end check of the scroll POC in headless Edge over the DevTools protocol (no packages needed).
// usage: node tools/apply-e2e.mjs [outDir]      → prints PASS/FAIL per check, writes screenshots to outDir
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = pathToFileURL(path.join(here, '..', 'apply.html')).href;
const OUT = path.resolve(process.argv[2] || path.join(here, '..', 'shots'));
fs.mkdirSync(OUT, { recursive: true });
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9344;
const prof = fs.mkdtempSync(path.join(process.env.TEMP || OUT, 'utp-e2e-'));
const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--window-size=1280,860',
  '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [], problems = [];
const check = (name, ok, info = '') => { process.stderr.write(ok ? '.' : 'F'); results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${info !== '' ? ' — ' + info : ''}`); };

let ws, id = 0; const pending = new Map();
async function connect() {
  let list;
  for (let i = 0; i < 80 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(250); } }
  ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type) && !String(d.params.args[0]?.value).includes('build/three.min.js" are deprecated')) problems.push(`console.${d.params.type}: ` + d.params.args.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') problems.push('log: ' + d.params.entry.text);
  };
}
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(expr.slice(0, 80) + ' → ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result?.result?.value;
}
async function until(expr, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr)) return true; await sleep(100); } return false; }
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); if (!r.result) throw new Error('screenshot ' + name + ': ' + JSON.stringify(r.error)); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64')); };
const viewport = (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
const load = async () => { await send('Page.navigate', { url: BASE }); await until(`document.readyState === 'complete' && !!window.__poc`); await sleep(300); };
const type = (text) => send('Input.insertText', { text });
const key = async (k, code, vk) => { for (const t of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key: k, code, windowsVirtualKeyCode: vk, text: t === 'keyDown' && k.length === 1 ? k : undefined }); };
const enter = async () => { for (const t of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); };
const setVal = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);
// Headless Edge drops to ~4 frames/s while a text field has focus (measured; real Chrome stays at 145 fps), which stalls
// smooth scrolling. So let go of the field while waiting for the scroll and the car to come to rest, then give focus back.
const settle = async () => {
  await js(`(() => { const el = document.activeElement; window.__held = el && el.tagName === 'INPUT' ? el : null; window.__held?.blur(); })()`);
  await until(`__poc.pendingY === null`, 15000);
  await until(`new Promise(r => { const y = scrollY; setTimeout(() => r(scrollY === y), 400); })`, 15000);
  const ok = await until(`Math.abs(__poc.cur - __poc.target) < 1`, 15000);
  await js(`window.__held?.focus({ preventScroll: true })`);
  return ok;
};
const bottom = async () => { await js(`scrollTo(0, document.documentElement.scrollHeight)`); await settle(); };
const fps = (label) => js(`new Promise(r => { let n = 0; const t0 = performance.now(), H = document.documentElement.scrollHeight - innerHeight; (function f() { n++; const t = (performance.now() - t0) / 1500; scrollTo(0, H * Math.min(1, t)); if (t < 1) requestAnimationFrame(f); else r(Math.round(n / 1.5)); })(); })`);
const secs = () => js(`[...document.querySelectorAll('.step')].map(s => s.dataset.id).join(',')`);
const active = () => js(`document.activeElement.id`);
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
const carXY = () => js(`(() => { const m = document.querySelector('#world > g:last-child').getAttribute('transform').match(/translate\\(([-\\d.]+) ([-\\d.]+)\\)/); return [+m[1], +m[2]]; })()`);

try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); await send('Page.bringToFront');
  await viewport(1280, 860);
  await load();
  const P = await js(`({ STN: __poc.STN, total: __poc.total, MIN: __poc.MIN_DATE })`);

  check('boot: only hero + login exist', (await secs()) === 'hero,login', await secs());
  check('boot: car at start', near(await js(`__poc.cur`), P.STN.hero));
  check('map: top view is the default', await js(`!__poc.pov.on && !document.body.classList.contains('pov') && document.getElementById('scene').getBoundingClientRect().width === innerWidth`));
  check('map: detailed vector map is drawn (windowed walls, lane lines, traffic, scale bar)', await js(`document.querySelectorAll('#world use').length > 300 && ['v-scooter', 'v-bus', 'v-taxi', 'v-scooter-p'].every((id) => document.querySelector('#world use[href="#' + id + '"]')) && document.querySelectorAll('#world path[stroke-dasharray]').length > 40 && document.querySelectorAll('#world path').length > 1500 && Math.abs(document.querySelector('#scalebar .bar').getBoundingClientRect().width - 20 * 12 * innerHeight / 1050) < 1.5`), await js(`[document.querySelectorAll('#world use').length, document.querySelectorAll('#world path').length, document.querySelectorAll('#world *').length].join('/')`));
  await shot('01-hero.jpg');
  await js(`document.getElementById('btn-view').click()`);
  check('pov: button switches to first-person and draws the scene', await js(`__poc.pov.on && document.body.classList.contains('pov') && __poc.pov.triangles > 5000 && document.getElementById('scene').getBoundingClientRect().width === 200`), String(await js(`__poc.pov.triangles`)));
  await shot('01b-hero-pov.jpg');
  await js(`document.getElementById('btn-view').click()`);
  check('pov: button switches back to the full map', await js(`!__poc.pov.on && document.getElementById('scene').getBoundingClientRect().width === innerWidth`));

  // buttons as an alternative to scrolling
  await js(`document.querySelector('[data-nav=start]').click()`); await settle();
  check('buttons: 開始 drives to the gate without scrolling', near(await js(`__poc.cur`), P.STN.login), String(await js(`__poc.cur`)));
  await js(`document.querySelector('#s-login [data-nav=prev]').click()`); await settle();
  check('buttons: 上一步 goes back', near(await js(`__poc.cur`), P.STN.hero) && (await js(`scrollY`)) === 0);
  check('buttons: bottom hint is a working button', await js(`!document.getElementById('pill').disabled`) && (await js(`document.getElementById('pill').click()`), await settle(), near(await js(`__poc.cur`), P.STN.login)));
  check('buttons: hint is not clickable while the step is incomplete', await js(`document.getElementById('pill').disabled && document.getElementById('pill').textContent.includes('登入')`));
  await js(`scrollTo(0, 0)`); await settle();
  // scrubbing: car distance follows scroll monotonically
  const samples = [];
  const maxY0 = await js(`document.documentElement.scrollHeight - innerHeight`);
  for (let i = 0; i <= 8; i++) { await js(`scrollTo(0, ${maxY0 * i / 8})`); await settle(); samples.push(Math.round(await js(`__poc.cur`))); }
  check('scrub: car advances monotonically with scroll', samples.every((v, i) => i === 0 || v >= samples[i - 1]) && samples[8] > samples[0], samples.join(' '));

  await bottom();
  check('gate: cannot scroll past login (car stops at barrier)', near(await js(`__poc.cur`), P.STN.login), String(await js(`__poc.cur`)));
  check('gate: barrier closed, hint explains', (await js(`__poc.barrier`)) === 0 && (await js(`document.getElementById('pill').textContent`)).includes('登入'));
  check('car: brake lights on while waiting at the barrier', await js(`document.getElementById('hero-car').classList.contains('braking') && getComputedStyle(document.querySelector('#hero-car .tail')).fill === 'rgb(255, 59, 43)'`));
  check('car: right indicator on before the turn into the gate, front wheels steered', await js(`document.getElementById('hero-car').classList.contains('right') && /rotate\\((?!0\\.0\\))/.test(document.querySelector('#hero-car .fw').getAttribute('transform'))`), await js(`document.getElementById('hero-car').className.baseVal + ' ' + document.querySelector('#hero-car .fw').getAttribute('transform')`));
  await shot('02-login-locked.jpg');

  await js(`document.getElementById('btn-login').click()`);
  check('login: empty submit is rejected with a message', (await secs()) === 'hero,login' && (await js(`document.querySelector('#s-login .err').textContent`)) !== '');
  check('login: focus returns to the empty field', (await active()) === 'f-account');
  await type('sport-office'); await enter();
  check('login: Enter moves to password', (await active()) === 'f-password');
  await type('demo1234'); await enter();
  check('login: choose step appears', (await secs()) === 'hero,login,choose');
  check('login: barrier opens', await until(`__poc.barrier === 1`));
  check('login: password not kept in the field', (await js(`document.getElementById('f-password').value`)) === '');
  check('buttons: 進入校園 appears after login', await js(`!document.querySelector('#s-login [data-nav=next]').hidden`));
  await shot('03-login-open.jpg');

  await bottom();
  check('choose: car waits at the fork until a choice is made', near(await js(`__poc.cur`), P.STN.choose), String(await js(`__poc.cur`)));
  await js(`scrollBy(0, -innerHeight * 0.9)`);
  check('car: reversing lights when the page is scrolled back up', await until(`__poc.carMotion.reverse && document.getElementById('hero-car').classList.contains('reversing')`, 3000));
  await bottom();
  await shot('04-choose.jpg');
  await js(`document.activeElement.blur()`);
  const tGo = Date.now();
  await key('1', 'Digit1', 49);
  await until(`__poc.pendingY === null`, 15000);
  check('pace: the drive from the fork to step 3 takes its time (3.1 s nominal; up to 5 s allowed for headless frame jitter)', Date.now() - tGo >= 1200 && Date.now() - tGo < 5000, (Date.now() - tGo) + ' ms');
  check('choose: key 1 opens the application route', (await secs()) === 'hero,login,choose,unit' && (await js(`__poc.state.mode`)) === 'apply');
  await settle();
  check('unit: first field focused, key not typed into it, car at station', (await active()) === 'f-unit' && (await js(`document.getElementById('f-unit').value`)) === '' && near(await js(`__poc.cur`), P.STN.unit), `${await active()} ${await js(`__poc.cur`)}`);

  await js(`document.querySelector('#s-unit [data-nav=next]').click()`);
  check('buttons: 下一步 on an empty step shows what is missing and stays', (await secs()).endsWith('unit') && (await js(`document.querySelector('#s-unit .err').textContent`)) !== '' && (await active()) === 'f-unit');
  await type('體育學系'); await enter(); await type('王小明'); await enter(); await type('not-an-email');
  check('unit: invalid email keeps the next step locked', (await secs()).endsWith('unit'));
  await js(`document.activeElement.select()`); await type('wang@utaipei.edu.tw');
  check('unit: valid input reveals the next step without a button', (await secs()).endsWith('unit,event'));
  await shot('05-unit.jpg');
  await enter(); await settle();
  check('event: Enter drives to the next step', near(await js(`__poc.cur`), P.STN.event) && (await js(`document.activeElement.name`)) === 'campus', String(await js(`__poc.cur`)));

  await js(`document.getElementById('campus-boai').click()`);
  const today = await js(`(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })()`);
  await setVal('#f-date', today); await setVal('#f-event', '系所評鑑訪視'); await js(`document.getElementById('f-date').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`);
  check('event: date inside 2 working days is refused', (await secs()).endsWith('event') && (await js(`document.querySelector('#f-date').closest('.field').querySelector('.err').textContent`)).includes('工作天'));
  await setVal('#f-date', P.MIN);
  check('event: earliest allowed date is accepted', (await secs()).endsWith('event,guests'), P.MIN);

  await js(`document.getElementById('f-event').focus()`); await enter(); await settle();
  check('guests: car at station, plate field focused', near(await js(`__poc.cur`), P.STN.guests) && (await active()) === 'g-0-plate', `${await active()} ${await js(`__poc.cur`)}`);
  await type('abc'); await js(`document.activeElement.blur()`);
  check('guests: short plate shows an error', (await js(`document.querySelector('#g-0-plate').closest('.field').querySelector('.err').textContent`)).includes('車號'));
  await js(`document.getElementById('g-0-plate').focus(); document.getElementById('g-0-plate').select()`); await type('abc-1234');
  check('guests: plate is upper-cased', (await js(`document.getElementById('g-0-plate').value`)) === 'ABC-1234');
  await setVal('#g-0-name', '陳教授'); await setVal('#g-0-phone', '0912345678'); await setVal('#g-0-from', '13:00'); await setVal('#g-0-to', '12:00');
  check('guests: leave-before-enter keeps it locked', (await secs()).endsWith('guests'));
  await setVal('#g-0-to', '17:00');
  check('guests: complete row reveals confirm', (await secs()).endsWith('guests,confirm'));
  await js(`document.getElementById('btn-add').click()`);
  check('guests: adding an empty second car blocks submit path', (await js(`document.querySelectorAll('.guest').length`)) === 2 && (await js(`document.getElementById('summary').textContent`)).includes('修正'));
  await setVal('#g-1-plate', '1234-XY'); await setVal('#g-1-name', '林委員'); await setVal('#g-1-phone', '0987-654-321'); await setVal('#g-1-from', '09:00'); await setVal('#g-1-to', '11:30');
  await shot('06-guests.jpg');

  await bottom();
  check('confirm: car waits at lot entrance', near(await js(`__poc.cur`), P.STN.confirm), String(await js(`__poc.cur`)));
  check('confirm: summary lists both plates', await js(`['ABC-1234', '1234-XY', '體育學系', '博愛校區'].every(t => document.getElementById('summary').textContent.includes(t))`));
  check('confirm: submit disabled until agreement', await js(`document.getElementById('btn-submit').disabled`));
  await js(`document.getElementById('f-agree').click()`);
  check('confirm: submit enabled after agreement', !(await js(`document.getElementById('btn-submit').disabled`)));
  await shot('07-confirm.jpg');
  await js(`document.getElementById('btn-submit').click()`); await settle();
  const recId = await js(`__poc.state.submitted && __poc.state.submitted.id`);
  check('submit: done step shows an application number', (await secs()).endsWith('confirm,done') && /^UT-\d{8}-\d{3}$/.test(recId || ''), recId);
  check('submit: record stored in this browser', await js(`JSON.parse(localStorage.getItem('utp-scroll-poc-v1'))[0].guests.length === 2`));
  check('submit: form is locked afterwards', await js(`document.getElementById('f-unit').disabled && document.getElementById('g-0-plate').disabled`));
  const xy = await carXY();
  check('submit: car is at the mapped parking entrance (stops at 108 m E, 60.5 m S of origin, 4.5 m short of it)', near(await js(`__poc.cur`), P.total.apply) && near(xy[0], 108 * 12, 3) && near(xy[1], 60.5 * 12, 3), xy.join(','));
  await sleep(600);
  await shot('08-parked.jpg');
  await js(`document.getElementById('btn-view').click()`);
  const cam = await js(`[__poc.pov.camera.position.x, __poc.pov.camera.position.y, __poc.pov.camera.position.z]`);
  check('pov: camera sits at the car, at eye height', near(cam[0], 108, 0.3) && near(cam[1], 1.25, 0.01) && near(cam[2], 60.5, 0.3), cam.map((v) => v.toFixed(1)).join(','));
  await js(`document.getElementById('btn-view').click()`);

  await js(`document.getElementById('btn-track').click()`); await settle();
  check('search: route switches to the office', (await secs()) === 'hero,login,choose,search' && near(await js(`__poc.cur`), P.total.search), `${await secs()} ${await js(`__poc.cur`)}`);
  check('search: own application found by number', await js(`document.getElementById('results').textContent.includes(${JSON.stringify(recId)})`));
  await setVal('#f-q', '1234xy');
  check('search: found by plate without dash', await js(`document.getElementById('results').textContent.includes(${JSON.stringify(recId)})`));
  await setVal('#f-q', 'UT-DEMO');
  check('search: demo record is labelled as demo', await js(`document.getElementById('results').textContent.includes('示範資料')`));
  await setVal('#f-q', 'zzz999');
  check('search: no match says so', await js(`document.getElementById('results').textContent.includes('找不到')`));
  await setVal('#f-q', recId); await sleep(200);
  await shot('09-search.jpg');
  await js(`scrollTo(0, 0)`); await settle();
  await js(`document.activeElement.blur()`);
  const f1 = await fps();
  results.push(`INFO scripted full-route scroll: ${f1} frames/s in headless Edge (not a pass/fail: headless frame pacing is erratic; measure in a real browser)`);
  check('desktop: no horizontal scroll', await js(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));

  // phone-sized viewport
  await viewport(390, 800, true); await load();
  check('mobile: no horizontal scroll', await js(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));
  await shot('10-mobile-hero.jpg');
  await bottom();
  check('mobile: car stops at barrier', near(await js(`__poc.cur`), P.STN.login), String(await js(`__poc.cur`)));
  const vis = await js(`(() => { const c = document.querySelector('#world > g:last-child').getBoundingClientRect(), k = document.querySelector('#s-login .card').getBoundingClientRect(); return [Math.round(c.bottom), Math.round(k.top)]; })()`);
  check('mobile: car is visible above the card', vis[0] <= vis[1], vis.join(' vs '));
  await shot('11-mobile-login.jpg');
  await setVal('#f-account', 'a'); await setVal('#f-password', 'b'); await js(`document.getElementById('btn-login').click()`);
  await js(`document.getElementById('btn-search').click()`); await settle(); await sleep(300);
  check('mobile: search route reachable by tapping', near(await js(`__poc.cur`), P.total.search), JSON.stringify(await js(`({ cur: __poc.cur, tgt: __poc.target, y: scrollY, max: document.documentElement.scrollHeight - innerHeight, k: __poc.knots().slice(-1), secs: [...document.querySelectorAll('.step')].map(s => s.dataset.id).join() })`)));
  await shot('12-mobile-search.jpg');

  check('no console errors or exceptions', problems.length === 0, problems.join(' | '));
} catch (e) {
  results.push('FAIL harness error — ' + e.message);
} finally {
  console.log(results.join('\n'));
  const fails = results.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(500);
  try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
}
