'use strict';
/* ============================================================================================
   "My applications": everything the signed-in account has filed in this browser, where each one
   stands in the sign-off chain, why it was returned, and the two things an applicant can still
   do to it (edit and send again, or withdraw).
   ============================================================================================ */
(() => {
  const { esc, store, session, ui } = UTP;
  const $ = (s, r = document) => r.querySelector(s);
  const app = $('#app');
  const wanted = new URLSearchParams(location.search).get('id');
  const openIds = new Set(wanted ? [wanted] : []);
  let query = '', confirming = null, user = null;

  function card(r) {
    const mine = !r.demo && r.user === user, st = UTP.statusOf(r);
    const acts = [];
    if (mine && st.key === 'returned') acts.push(`<a class="btn small" href="form.html?edit=${encodeURIComponent(r.id)}">修改後重送</a>`);
    if (mine && ['head', 'office', 'returned'].includes(st.key)) acts.push(confirming === r.id
      ? `<span class="confirm" role="group" aria-label="確認撤回">確定撤回這筆申請？<button class="btn small ghost danger" type="button" data-withdraw-yes="${esc(r.id)}">確定撤回</button><button class="btn small ghost" type="button" data-withdraw-no>取消</button></span>`
      : `<button class="btn small ghost danger" type="button" data-withdraw="${esc(r.id)}">撤回申請</button>`);
    return `<article class="rec" id="rec-${esc(r.id)}" data-id="${esc(r.id)}">
      <header class="rec-head">
        <div><h3>${esc(r.event)}</h3>
          <p class="meta">${esc(UTP.dateRange(r))} · ${esc(r.campus)} · ${r.guests.length} 輛車 · <span class="plate">${esc(r.id)}</span></p></div>
        <div class="rec-state">${ui.tag(r)}${r.demo ? '<span class="tag muted">示範資料</span>' : ''}</div>
      </header>
      ${ui.chain(r)}${ui.nextLine(r)}
      <details${openIds.has(r.id) ? ' open' : ''}><summary>申請內容與簽核紀錄</summary>
        <div class="rec-more">
          <section><h4>申請內容</h4><dl class="sum"><dt>申請單位</dt><dd>${esc(r.unit)}</dd><dt>申請人</dt><dd>${esc(r.applicant)}（${esc(r.email)}）</dd><dt>送出時間</dt><dd>${UTP.stamp(r.createdAt)}</dd></dl></section>
          <section><h4>車輛</h4><ul class="cars">${r.guests.map((g) => `<li><span class="plate">${esc(g.plate)}</span><span>${esc(g.name)}</span><span>${esc(g.from)}–${esc(g.to)}${g.overnight ? '（隔日）' : ''}</span></li>`).join('')}</ul></section>
          <section><h4>簽核紀錄</h4>${ui.log(r)}</section>
        </div>
      </details>
      ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</article>`;
  }

  function list() {
    const own = store.mine(user), q = query.trim();
    const box = $('#list'); if (!box) return;
    if (q) {
      const hit = store.find(q, [...own, ...store.all().filter((r) => r.demo)]);
      box.innerHTML = hit.length ? hit.map(card).join('') : `<p class="note warn">找不到符合「${esc(q)}」的申請。這裡只查得到帳號「${esc(user)}」在這個瀏覽器送出的申請，以及示範資料。</p>`;
    } else {
      box.innerHTML = own.length ? own.map(card).join('') : `<div class="empty"><p><strong>這個帳號還沒有送出過申請。</strong></p>
        <p>送出第一筆之後，簽核進度會顯示在這裡。想先看看畫面，可以在上面輸入示範編號 <span class="plate">UT-DEMO-101</span>。</p>
        <div class="acts"><a class="btn small" href="form.html">用快速表單申請</a><a class="btn ghost small" href="index.html">開車申請</a></div></div>`;
    }
    $('#count').textContent = q ? '' : own.length ? `共 ${own.length} 筆，${own.filter((r) => ['head', 'office'].includes(UTP.statusOf(r).key)).length} 筆簽核中` : '';
  }

  function start() {
    ui.header('status.html');
    user = session.user();
    if (!user) {
      app.innerHTML = '<section class="panel-card" id="signin"></section>';
      ui.signIn($('#signin'), start, { title: '登入後查看申請' });
      return;
    }
    app.innerHTML = `<div class="listbar">
        <p class="meta" id="count" aria-live="polite"></p>
        <label class="search"><span class="sr">用申請編號或車號查詢，留空顯示全部</span><input id="f-q" type="search" autocomplete="off" spellcheck="false" placeholder="查詢申請編號或車號"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg></label>
      </div>
      <div id="list" aria-live="polite"></div>`;
    list();
    if (wanted) { const el = document.getElementById('rec-' + wanted); if (el) el.scrollIntoView({ block: 'center' }); else { query = wanted; $('#f-q').value = wanted; list(); } }
  }

  app.addEventListener('input', (e) => { if (e.target.id === 'f-q') { query = e.target.value; confirming = null; list(); } });
  app.addEventListener('toggle', (e) => { const id = e.target.closest?.('.rec')?.dataset.id; if (id) { if (e.target.open) openIds.add(id); else openIds.delete(id); } }, true);
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.withdraw) { confirming = b.dataset.withdraw; list(); app.querySelector('[data-withdraw-no]')?.focus(); }
    else if ('withdrawNo' in b.dataset) { const id = confirming; confirming = null; list(); app.querySelector(`[data-withdraw="${CSS.escape(id)}"]`)?.focus(); }
    else if (b.dataset.withdrawYes) { confirming = null; store.withdraw(b.dataset.withdrawYes); list(); }
  });
  store.onChange(() => { if (session.user() !== user) start(); else if (user) list(); });       // a reviewer acted in another tab, or the account changed

  start();
})();
