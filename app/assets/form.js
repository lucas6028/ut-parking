'use strict';
/* ============================================================================================
   Plain one-page application form: the same fields and rules as the drive-through page, without
   the map. Also where a returned application is edited and sent again (form.html?edit=<number>).
   ============================================================================================ */
(() => {
  const { esc, V, VG, formOK, blankGuest, store, session, profile, ui } = UTP;
  const $ = (s, r = document) => r.querySelector(s);
  const app = $('#app');
  const editId = new URLSearchParams(location.search).get('edit');
  const touched = new Set();
  let form = null, min = UTP.minDate(), editing = null;

  const attrsOf = (a) => Object.entries({ type: 'text', ...a }).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
  /* What a text field is for, drawn at the left of its box. Date and time fields are left alone: core.js gives them a
     calendar and a clock at the right, where they say that the field opens a picker. The outlines are Tabler's, drawn
     as thin as those two. */
  const icon = (...d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.map((p) => `<path d="${p}"/>`).join('')}</svg>`;
  const ICON = {
    unit: icon('M3 21h18', 'M9 8h1', 'M9 12h1', 'M9 16h1', 'M14 8h1', 'M14 12h1', 'M14 16h1', 'M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16'),
    person: icon('M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2'),
    mail: icon('M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10z', 'M3 7l9 6l9 -6'),
    event: icon('M5 5a5 5 0 0 1 7 0a5 5 0 0 0 7 0v9a5 5 0 0 1 -7 0a5 5 0 0 0 -7 0v-9z', 'M5 21v-7'),
    car: icon('M7 17m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0', 'M17 17m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0', 'M5 17h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5'),
    phone: icon('M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5l1.5 -2.5l5 2v4a2 2 0 0 1 -2 2a16 16 0 0 1 -15 -15a2 2 0 0 1 2 -2'),
  };
  // the icon comes after the input so that the stylesheet can colour it by the input's state
  const boxed = (input, ico) => (ico ? `<span class="inbox">${input}${ICON[ico]}</span>` : input);
  const field = (key, label, a = {}, ico = '') => `<label class="field"><span class="lab">${label}</span>${boxed(`<input id="f-${key}" data-key="${key}" ${attrsOf(a)} value="${esc(form[key])}">`, ico)}<span class="err"></span></label>`;

  function start() {
    ui.header('form.html');
    const user = session.user();
    if (!user) {
      app.innerHTML = '<section class="panel-card" id="signin"></section>';
      ui.signIn($('#signin'), start, { title: '登入後填寫申請' });
      return;
    }
    if (editId) {
      const rec = store.get(editId);
      const why = !rec || rec.user !== user ? '找不到這筆申請，或它不是用目前的帳號送出的。' : rec.withdrawn ? '這筆申請已經撤回，不能再修改。' : !rec.returned ? '只有被退回的申請可以修改後重送。' : '';
      if (why) { app.innerHTML = `<section class="panel-card"><h2>無法修改 ${esc(editId)}</h2><p>${why}</p><div class="acts"><a class="btn small" href="status.html">回到我的申請</a><a class="btn ghost small" href="form.html">填一筆新的</a></div></section>`; return; }
      editing = rec; min = UTP.minDate(rec.createdAt);          // the two-working-day rule counts from when it was first filed
      form = { ...UTP.blankForm(), ...rec, guests: rec.guests.map((g) => ({ ...blankGuest(), ...g })), agree: false };
      $('#title').textContent = `修改後重送 ${rec.id}`;
      $('#lede').textContent = '改好被退回的地方再送出。重送後會從單位主管核章重新開始。';
      document.title = `修改 ${rec.id} · 臨時停車申請`;
    } else form = profile.fill(UTP.blankForm(), user);
    render();
  }

  function render() {
    const seg = (v) => `<label><input type="radio" name="campus" value="${v}" ${form.campus === v ? 'checked' : ''}><span>${v}</span></label>`;
    app.innerHTML = `
      ${editing ? `<section class="panel-card" id="returned"><h2>退回原因</h2>${ui.nextLine(editing)}</section>` : ''}
      <form id="appform" novalidate>
        <section class="panel-card"><h2>1　申請單位</h2>
          ${field('unit', '申請單位', { placeholder: '例：體育學系' }, 'unit')}
          <div class="row2 stack">${field('applicant', '申請人', { autocomplete: 'off' }, 'person')}${field('email', 'Email', { type: 'email', inputmode: 'email', placeholder: 'name@utaipei.edu.tw', autocapitalize: 'none' }, 'mail')}</div>
        </section>
        <section class="panel-card"><h2>2　活動</h2>
          <div class="field" role="radiogroup" aria-labelledby="lab-campus"><span class="lab" id="lab-campus">停車校區</span>
            <div class="seg">${UTP.CAMPUSES.map(seg).join('')}</div><span class="err" id="err-campus"></span></div>
          <div class="row2 stack">${field('date', `活動開始日期 <span class="hint">（最早 ${min.slice(5).replace('-', '/')}）</span>`, { type: 'date', min })}${field('dateEnd', '活動結束日期 <span class="hint">（單日免填）</span>', { type: 'date', min, 'data-from': 'f-date' })}</div>
          <p class="note">須於活動 ${UTP.LEAD} 個工作天前提出，已扣除週末與國定假日。</p>
          ${field('event', '活動名稱', {}, 'event')}
        </section>
        <section class="panel-card"><h2>3　貴賓名單</h2>
          <p class="note">本校採車牌辨識系統，請務必確認車號正確。</p>
          <div id="guest-list"></div>
          <button class="btn ghost small" id="btn-add" type="button">＋ 再加一輛</button>
        </section>
        <section class="panel-card"><h2>4　確認送出</h2>
          <ol class="rules"><li>車輛請依規定路線及限速行駛，並停放於停車格內；違規者日後不再受理申請。</li><li>本校僅提供停車空間，不負車輛保管責任。</li></ol>
          <label class="agree"><input type="checkbox" id="f-agree"><span>我已確認車號正確，並同意上述注意事項。</span></label>
          <p class="note warn" id="form-err" role="alert" hidden></p>
          <button class="btn" id="btn-submit" type="submit">${editing ? '重新送出' : '送出申請'}</button>
        </section>
      </form>`;
    renderGuests();
  }

  function renderGuests() {
    const many = form.guests.length > 1;
    const gi = (i, k, label, a, ico = '') => `<label class="field"><span class="lab">${label}</span>${boxed(`<input id="g-${i}-${k}" data-g="${i}.${k}" ${attrsOf(a)} value="${esc(form.guests[i][k])}">`, ico)}<span class="err"></span></label>`;
    $('#guest-list').innerHTML = form.guests.map((g, i) => `
      <div class="guest"><header><span>第 ${i + 1} 輛</span>${many ? `<button class="linkbtn danger" type="button" data-remove="${i}">移除</button>` : ''}</header>
        ${gi(i, 'plate', '車號', { class: 'plate', placeholder: 'ABC-1234', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 9 }, 'car')}
        <div class="row2">${gi(i, 'name', '姓名', { autocomplete: 'off' }, 'person')}${gi(i, 'phone', '聯絡電話', { type: 'tel', inputmode: 'tel', placeholder: '0912345678', autocomplete: 'off' }, 'phone')}</div>
        <div class="row2">${gi(i, 'from', '進入時間', { type: 'time' })}${gi(i, 'to', '離開時間', { type: 'time', 'data-from': `g-${i}-from`, 'data-overnight': `g-${i}-overnight` })}</div>
        <label class="agree small"><input type="checkbox" id="g-${i}-overnight" data-g="${i}.overnight" ${g.overnight ? 'checked' : ''}><span>隔天才離開（跨日停放）</span></label>
      </div>`).join('');
    $('#guest-list').querySelectorAll('input').forEach((el) => touched.has(el.id) && showErr(el));
  }

  function showErr(el) {
    let msg = '';
    if (el.dataset.key) msg = V[el.dataset.key](form[el.dataset.key], form, min);
    else if (el.dataset.g) { const [i, k] = el.dataset.g.split('.'); const g = form.guests[i]; if (g && VG[k]) msg = VG[k](g[k], g); }
    const err = el.closest('.field')?.querySelector('.err'); if (err) err.textContent = msg;
    el.setAttribute('aria-invalid', msg ? 'true' : 'false');
    return msg;
  }

  app.addEventListener('input', (e) => {
    const el = e.target; if (!form) return;
    if (el.dataset.key) { form[el.dataset.key] = el.value; if (el.dataset.key === 'date') { const e2 = $('#f-dateEnd'); if (e2.value) { touched.add(e2.id); showErr(e2); } } }
    else if (el.name === 'campus') { form.campus = el.value; $('#err-campus').textContent = ''; }
    else if (el.dataset.g) {
      const [i, k] = el.dataset.g.split('.');
      if (k === 'plate' && !e.isComposing) { const s = el.selectionStart; el.value = el.value.toUpperCase(); try { el.setSelectionRange(s, s); } catch { /* not all types support it */ } }
      form.guests[i][k] = el.type === 'checkbox' ? el.checked : el.value;
      if (k === 'from' || k === 'overnight') { const to = document.getElementById(`g-${i}-to`); if (to && touched.has(to.id)) showErr(to); }
    }
    else if (el.id === 'f-agree') form.agree = el.checked;
    else return;
    if (touched.has(el.id)) showErr(el);
    const note = $('#form-err'); if (note && !note.hidden && formOK(form, min) && form.agree) note.hidden = true;
  });
  app.addEventListener('focusout', (e) => { const el = e.target; if (form && el.matches?.('input[data-key], input[data-g]') && el.type !== 'checkbox' && el.value !== '') { touched.add(el.id); showErr(el); } });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !form) return;
    if (b.id === 'btn-add') { form.guests.push(blankGuest()); renderGuests(); document.getElementById(`g-${form.guests.length - 1}-plate`).focus(); }
    else if (b.dataset.remove) { form.guests.splice(+b.dataset.remove, 1); touched.forEach((t) => t.startsWith('g-') && touched.delete(t)); renderGuests(); $('#btn-add').focus(); }
  });
  app.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id !== 'appform') return;
    const bad = [], campusErr = V.campus(form.campus), note = $('#form-err');
    $('#err-campus').textContent = campusErr;
    e.target.querySelectorAll('input').forEach((el) => {          // in page order, so focus goes to the first problem
      if (el.name === 'campus') { if (campusErr && !bad.some((x) => x.name === 'campus')) bad.push(el); return; }
      if (el.type === 'checkbox' || !(el.dataset.key || el.dataset.g)) return;
      touched.add(el.id); if (showErr(el)) bad.push(el);
    });
    if (bad.length) { note.hidden = false; note.textContent = `還有 ${bad.length} 個欄位需要修正，已標示在上面。`; bad[0].focus(); return; }
    if (!form.agree) { note.hidden = false; note.textContent = '請先勾選同意注意事項。'; $('#f-agree').focus(); return; }
    const user = session.user();
    const rec = editing ? store.resubmit(editing.id, form) : store.submit(form, user);
    if (!rec) { note.hidden = false; note.textContent = '送出失敗：這筆申請的狀態已經改變，請回到「我的申請」確認。'; return; }
    profile.save(user, form);
    form = null;
    app.innerHTML = `<section class="panel-card" id="done">
        <p class="eyebrow">${editing ? '已重新送出' : '已送出'}</p>
        <h2 id="done-title" tabindex="-1">申請已送出，等待單位主管核章</h2>
        <p class="bigid plate" id="done-id">${esc(rec.id)}</p>
        ${ui.chain(rec)}
        <p class="note">事務組完成車牌建檔後，辨識系統才會放行。進度會顯示在「我的申請」。</p>
        <div class="acts"><a class="btn small" href="status.html?id=${encodeURIComponent(rec.id)}">查看我的申請</a><a class="btn ghost small" href="form.html">再申請一筆</a></div>
      </section>`;
    $('#done-title').focus();
    scrollTo(0, 0);
  });

  start();
})();
