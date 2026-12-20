// End-to-end check of the drive-through application page in headless Edge.
// usage: node tools/apply-e2e.mjs [outDir]      → prints PASS/FAIL per check, writes screenshots to outDir
import { open, pageUrl, sleep } from './cdp.mjs';

const BASE = pageUrl('apply.html');
const { results, check, send, js, until, shot, viewport, setVal, click, finish } = await open({ port: 9344, tag: 'apply' });
const load = async () => { await send('Page.navigate', { url: BASE }); await until(`document.readyState === 'complete' && !!window.__poc`); await sleep(300); };
const type = (text) => send('Input.insertText', { text });
const key = async (k, code, vk) => { for (const t of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key: k, code, windowsVirtualKeyCode: vk, text: t === 'keyDown' && k.length === 1 ? k : undefined }); };
const enter = async () => { for (const t of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); };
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
// Scroll to the end of the page, then try once more: if the page grew in the meantime (a card still laying out), the
// second jump moves further and we go again. Counted, so the report says whether that ever happens.
let rescrolls = 0;
const bottom = async () => {
  for (let i = 0; i < 4; i++) {
    const y0 = i ? await js(`scrollY`) : -1;
    await js(`scrollTo(0, document.documentElement.scrollHeight)`); const t0 = Date.now(), ok = await settle();
    if (!ok) results.push('INFO car did not come to rest: ' + await js(`JSON.stringify({ ms: ${'${Date.now() - t0}'}, cur: Math.round(__poc.cur), target: Math.round(__poc.target), y: scrollY, pendingY: __poc.pendingY, hidden: document.hidden, vis: document.visibilityState, focus: document.hasFocus(), raf: new Promise((r) => { const t = performance.now(); requestAnimationFrame(() => r(Math.round(performance.now() - t))); setTimeout(() => r('no frame in 3 s'), 3000); }) })`.replace('raf: new', 'raf: 0, x: new')) );
    if (i && (await js(`scrollY`)) <= y0 + 2) return;
    if (i) rescrolls++;
  }
};
const fps = (label) => js(`new Promise(r => { let n = 0; const t0 = performance.now(), H = document.documentElement.scrollHeight - innerHeight; (function f() { n++; const t = (performance.now() - t0) / 1500; scrollTo(0, H * Math.min(1, t)); if (t < 1) requestAnimationFrame(f); else r(Math.round(n / 1.5)); })(); })`);
const secs = () => js(`[...document.querySelectorAll('.step')].map(s => s.dataset.id).join(',')`);
const active = () => js(`document.activeElement.id`);
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
const carXY = () => js(`(() => { const m = document.querySelector('#world > g:last-child').getAttribute('transform').match(/translate\\(([-\\d.]+) ([-\\d.]+)\\)/); return [+m[1], +m[2]]; })()`);

try {
  await load();
  const P = await js(`({ STN: __poc.STN, total: __poc.total, MIN: __poc.MIN_DATE })`);

  check('boot: only hero + login exist', (await secs()) === 'hero,login', await secs());
  check('boot: the opening card gives the earliest event date, today plus two working days', await js(`(() => { const d = UTP.parseYmd(UTP.minDate()); return document.getElementById('earliest').textContent.includes((d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日'); })()`), await js(`document.getElementById('earliest').textContent`));
  check('boot: car at start', near(await js(`__poc.cur`), P.STN.hero));
  check('map: fills the window', await js(`document.getElementById('scene').getBoundingClientRect().width === innerWidth`));
  check('map: detailed vector map is drawn (windowed walls, lane lines, traffic, scale bar)', await js(`document.querySelectorAll('#world use').length > 300 && ['v-scooter', 'v-bus', 'v-taxi', 'v-scooter-p'].every((id) => document.querySelector('#world use[href="#' + id + '"]')) && document.querySelectorAll('#world path[stroke-dasharray]').length > 40 && document.querySelectorAll('#world path').length > 1500 && Math.abs(document.querySelector('#scalebar .bar').getBoundingClientRect().width - 20 * 12 * innerHeight / 1050) < 1.5`), await js(`[document.querySelectorAll('#world use').length, document.querySelectorAll('#world path').length, document.querySelectorAll('#world *').length].join('/')`));
  check('boot: the opening card has no colour picker; the swatches are folded away behind their button', await js(`!document.querySelector('#flow .sw, #flow .swatches') && document.querySelectorAll('#car-colours .sw').length === 6 && !!document.querySelector('#btn-car svg') && document.getElementById('car-colours').getBoundingClientRect().width === 0 && document.getElementById('btn-car').getAttribute('aria-expanded') === 'false'`));
  await shot('01-hero.jpg');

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
  check('login: the header shows the account straight away', (await js(`document.querySelector('#navmenu .acct')?.textContent || ''`)).includes('sport-office'));
  check('login: barrier opens', await until(`__poc.barrier === 1`));
  check('gate: the way out has its own barrier, which stays down', await js(`(() => { const o = document.getElementById('barrier-out'); return !!o && o.querySelectorAll('rect').length === 5 && !o.hasAttribute('transform'); })()`));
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
  await click('#g-0-from'); await sleep(200);
  check('guests: the time field opens its list inside the window, and the pick reaches the form without moving the car', await js(`(() => { const r = document.querySelector('.timepop').getBoundingClientRect(), at = __poc.cur; const inside = r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; document.querySelector('.timepop [data-t="10:30"]').click(); return inside && !document.querySelector('.timepop') && __poc.state.form.guests[0].from === '10:30' && document.activeElement.id === 'g-0-from' && __poc.cur === at; })()`));
  await click('#g-0-to'); await sleep(200); await shot('06b-time-list.jpg'); await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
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
  check('submit: record stored in the shared store under the signed-in account', await js(`(() => { const r = UTP.store.all()[0]; return r.guests.length === 2 && r.user === 'sport-office' && r.stage === 1 && r.log[0].action === 'submit'; })()`));
  check('submit: form is locked afterwards', await js(`document.getElementById('f-unit').disabled && document.getElementById('g-0-plate').disabled`));
  const xy = await carXY();
  check('submit: car is at the mapped parking entrance (stops at 108.3 m E, 60.5 m S of origin, 4 m short of it)', near(await js(`__poc.cur`), P.total.apply) && near(xy[0], 108.3 * 12, 3) && near(xy[1], 60.5 * 12, 3), xy.join(','));
  check('car park entrance: the route ends in front of a ramp that drops under a canopy (ramp ahead of the car and in line with it, canopy over its far end, the P on the canopy)', await js(`(() => { const box = (id) => document.getElementById(id)?.getBoundingClientRect(), car = document.querySelector('#hero-car .paint').getBoundingClientRect(), ramp = box('garage-ramp'), roof = box('garage-canopy'), p = box('garage-p'); if (!ramp || !roof || !p) return false;
    const cx = (car.left + car.right) / 2, px = (p.left + p.right) / 2, py = (p.top + p.bottom) / 2;
    return ramp.left < car.left && ramp.right > car.right && ramp.bottom <= car.top && ramp.height > car.height * 2 && roof.top < ramp.bottom - car.height && roof.bottom < car.top && roof.left <= ramp.left && roof.right >= ramp.right
      && px > roof.left && px < roof.right && py > roof.top && py < roof.bottom && Math.abs(px - cx) < 6; })()`));
  check('car park entrance: at least half a metre of paving between the east wall of 公誠樓 and the ramp, its walls and its canopy', await js(`(() => { const G = __poc.GARAGE, o = BOAI.buildings.find((b) => b.n === '公誠樓').o, se = o.reduce((a, b) => (b[0] - b[1] > a[0] - a[1] ? b : a)), ne = o.reduce((a, b) => (b[0] + b[1] > a[0] + a[1] ? b : a));
    const wallX = (y) => se[0] + (ne[0] - se[0]) * (y - se[1]) / (ne[1] - se[1]);      // the wall runs 7° east of north, so the far end of the canopy is the tight spot
    return [G.top - 5.3, G.top, G.mouth, G.end + 0.2 * G.h].every((y) => G.x0 - 0.35 - wallX(y) >= 0.5); })()`), await js(`(() => { const G = __poc.GARAGE, o = BOAI.buildings.find((b) => b.n === '公誠樓').o; return 'gap at the canopy end: ' + (G.x0 - 0.35 - (o[1][0] + (o[2][0] - o[1][0]) * (G.end + 0.2 * G.h - o[1][1]) / (o[2][1] - o[1][1]))).toFixed(2) + ' m'; })()`));
  await sleep(600);
  await shot('08-parked.jpg');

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

  // ---- back on the page later: the session, remembered details and the extras of this page ----
  await load();
  check('session: still signed in after a reload, the barrier is already up', (await secs()) === 'hero,login,choose' && (await js(`__poc.state.user`)) === 'sport-office' && (await js(`document.querySelector('#s-login h2').textContent`)).includes('已登入') && await until(`__poc.barrier === 1`));
  check('header: mark and name, the four pages as links in the bar with this one marked, and the signed-in account', await js(`(() => { const a = [...document.querySelectorAll('#navmenu a')]; return a.length === 4 && a.every((x) => x.getBoundingClientRect().width > 0) && document.querySelector('#navmenu a[aria-current=page]').getAttribute('href') === 'apply.html' && document.querySelector('#navmenu .acct').textContent.includes('sport-office') && getComputedStyle(document.querySelector('.navbtn')).display === 'none' && document.querySelector('.brand .mark').naturalWidth > 0 && document.querySelector('.brand small').textContent === '臺北市立大學' && document.querySelector('#s-hero .eyebrow').textContent.includes('非學校官方') && !document.querySelector('.topbar .viewbtn') && document.querySelectorAll('.viewtools .viewbtn').length === 3; })()`));
  await click('#btn-car');
  check('car colour: the button beside night and sound opens the swatches above it, inside the window', await js(`(() => { const p = document.getElementById('car-colours').getBoundingClientRect(), b = document.getElementById('btn-car').getBoundingClientRect(); return document.getElementById('btn-car').getAttribute('aria-expanded') === 'true' && document.querySelector('#car-colours .lab').textContent === '選你的車色' && [...document.querySelectorAll('#car-colours .sw')].map((b) => b.textContent).join('') === '紅黃藍綠白黑' && document.activeElement.dataset.colour === localStorage.getItem('utp-car') && p.width > 0 && p.bottom <= b.top && p.left >= 0 && p.right <= innerWidth && p.top >= 0; })()`));
  await click('.sw[data-colour=blue]');
  check('car colour: a swatch repaints the car, is remembered, shows on the button, and the swatches stay open for another try', await js(`getComputedStyle(document.getElementById('hero-car')).getPropertyValue('--car').trim() === '#1f5fa8' && localStorage.getItem('utp-car') === 'blue' && document.querySelector('.sw[data-colour=blue]').getAttribute('aria-checked') === 'true' && document.querySelectorAll('.sw[aria-checked=true]').length === 1 && getComputedStyle(document.querySelector('#btn-car svg path')).fill === 'rgb(31, 95, 168)' && document.getElementById('btn-car').title === '車色：藍' && !document.getElementById('car-colours').hidden`));
  await shot('09a-car-colours.jpg');
  await js(`document.querySelector('.sw[data-colour=blue]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  check('car colour: the selected swatch carries a tick, and the arrow keys walk the colours', await js(`localStorage.getItem('utp-car') === 'green' && document.activeElement.dataset.colour === 'green' && getComputedStyle(document.querySelector('.sw[data-colour=green] i'), '::after').content !== 'none' && getComputedStyle(document.querySelector('.sw[data-colour=blue] i'), '::after').content === 'none'`));
  await click('.sw[data-colour=blue]');
  const shut = () => js(`document.getElementById('car-colours').hidden && document.getElementById('car-colours').getBoundingClientRect().width === 0 && document.getElementById('btn-car').getAttribute('aria-expanded') === 'false'`);
  await js(`document.body.click()`); const byClick = await shut();
  await click('#btn-car'); await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); const byEsc = (await shut()) && (await active()) === 'btn-car';
  await click('#btn-car'); await js(`scrollTo(0, 40)`); const byScroll = await until(`document.getElementById('car-colours').hidden`, 2000);
  await click('#btn-car'); await click('#btn-car'); const byButton = await shut();
  check('car colour: a click elsewhere, Escape (focus back on the button), driving on, or the button again puts the swatches away', byClick && byEsc && byScroll && byButton, JSON.stringify({ byClick, byEsc, byScroll, byButton }));
  await js(`scrollTo(0, 0)`); await settle();
  await click('#btn-night');
  check('night: the button darkens the map and turns the headlights on', await js(`document.body.classList.contains('night') && document.body.classList.contains('lights') && document.getElementById('btn-night').title === '切換為日間' && !!document.querySelector('#btn-night svg') && document.getElementById('btn-night').getAttribute('aria-label') === '夜間' && getComputedStyle(document.querySelector('#hero-car .beam')).display !== 'none'`));
  await shot('09b-night.jpg');
  await click('#btn-night'); await click('#btn-sound');
  check('sound: the button switches it off', await js(`document.getElementById('btn-sound').title === '音效：關' && document.querySelectorAll('#btn-sound svg path').length === 4 && document.getElementById('btn-sound').getAttribute('aria-pressed') === 'false' && !document.body.classList.contains('night')`));
  await click('#btn-apply'); await settle();
  check('remembered details: unit, name and email are filled in, so the next step is already open', (await js(`document.getElementById('f-unit').value`)) === '體育學系' && (await js(`document.getElementById('f-email').value`)) === 'wang@utaipei.edu.tw' && (await secs()) === 'hero,login,choose,unit,event');
  check('holidays: the earliest date is a working day outside the holiday list', await js(`(() => { const d = UTP.parseYmd(__poc.MIN_DATE); return UTP.isWorkday(d) && !__poc.HOLIDAYS.has(__poc.MIN_DATE) && __poc.HOLIDAYS.has('2026-12-25'); })()`), P.MIN);
  await js(`document.getElementById('campus-tianmu').click()`);
  check('campus: choosing 天母 explains that the map stays on 博愛', await js(`!document.getElementById('tianmu-note').hidden`));
  await setVal('#f-date', '2099-03-10'); await setVal('#f-dateEnd', '2099-03-09'); await js(`document.getElementById('f-dateEnd').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`); await setVal('#f-event', '研討會');
  check('multi-day: an end date before the start keeps the step locked and says why', (await secs()).endsWith('event') && (await js(`document.querySelector('#f-dateEnd').closest('.field').querySelector('.err').textContent`)).includes('結束日期'));
  await setVal('#f-dateEnd', '2099-03-11');
  check('multi-day: a valid end date opens the guest list', (await secs()).endsWith('event,guests'));
  await setVal('#g-0-plate', 'NIGHT-01'); await setVal('#g-0-name', '夜間講者'); await setVal('#g-0-phone', '02-23113040'); await setVal('#g-0-from', '22:00'); await setVal('#g-0-to', '06:00');
  check('overnight: leaving before arriving is refused until the overnight box is ticked', (await secs()).endsWith('guests'));
  await click('#g-0-overnight');
  check('overnight: ticking it opens the confirm step, and the summary says so', (await secs()).endsWith('guests,confirm') && (await js(`document.getElementById('summary').textContent`)).includes('隔日') && (await js(`document.getElementById('summary').textContent`)).includes('2099-03-10 ～ 2099-03-11'));
  await click('#f-agree'); await click('#btn-submit'); await settle();
  check('second barrier: the car park barrier lifts once the application is sent', await until(`document.querySelector('#s-done') && __poc.state.submitted.dateEnd === '2099-03-11' && __poc.state.submitted.guests[0].overnight === true`) && await js(`document.getElementById('link-status').getAttribute('href') === 'status.html'`));
  check('both sides: the reviewer side is one click away in the bar, and the sent card links straight to this application on the desk', await js(`(() => { const r = document.querySelector('#navmenu a[href="review.html"]'); return r.getBoundingClientRect().width > 0 && document.getElementById('link-review').getAttribute('href') === 'review.html?id=' + __poc.state.submitted.id; })()`));
  await js(`UTP.store.decide(__poc.state.submitted.id, 'head', 'return', '請補活動公文')`); await sleep(100);
  check('live status: a return made at the reviewer\'s desk shows on the done card with the reason and a way to fix it', await js(`(() => { const t = document.getElementById('done-chain'); return t.textContent.includes('請補活動公文') && t.querySelector('.chain .stop') && t.querySelector('a[href^="form.html?edit="]'); })()`));
  await js(`UTP.session.signOut()`);

  // phone-sized viewport
  await viewport(390, 800, true); await load();
  check('mobile: no horizontal scroll', await js(`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));
  await shot('10-mobile-hero.jpg');
  await click('#btn-car');
  check('mobile: the swatches open below the button and fit the screen', await js(`(() => { const p = document.getElementById('car-colours').getBoundingClientRect(), b = document.getElementById('btn-car').getBoundingClientRect(); return p.width > 0 && p.top >= b.bottom && p.left >= 0 && p.right <= innerWidth; })()`), await js(`JSON.stringify(document.getElementById('car-colours').getBoundingClientRect())`));
  await shot('10b-mobile-car-colours.jpg');
  await click('#btn-car');
  await bottom();
  check('mobile: car stops at barrier', near(await js(`__poc.cur`), P.STN.login), String(await js(`__poc.cur`)));
  const vis = await js(`(() => { const c = document.querySelector('#world > g:last-child').getBoundingClientRect(), k = document.querySelector('#s-login .card').getBoundingClientRect(); return [Math.round(c.bottom), Math.round(k.top)]; })()`);
  check('mobile: car is visible above the card', vis[0] <= vis[1], vis.join(' vs '));
  await shot('11-mobile-login.jpg');
  await setVal('#f-account', 'a'); await setVal('#f-password', 'b'); await js(`document.getElementById('btn-login').click()`);
  await js(`document.getElementById('btn-search').click()`); await settle(); await sleep(300);
  check('mobile: search route reachable by tapping', near(await js(`__poc.cur`), P.total.search), JSON.stringify(await js(`({ cur: __poc.cur, tgt: __poc.target, y: scrollY, max: document.documentElement.scrollHeight - innerHeight, k: __poc.knots().slice(-1), secs: [...document.querySelectorAll('.step')].map(s => s.dataset.id).join() })`)));
  await shot('12-mobile-search.jpg');

  results.push(`INFO scroll-to-end: the page had grown after the first jump ${rescrolls} time(s) in this run`);
  await finish();
} catch (e) {
  await finish(e);
}
