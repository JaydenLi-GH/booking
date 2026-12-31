import { $, html, show, api, rpc, today, addDays, wd, md, hm, when, money, dayOf, toIso } from './common.js?v=2e930ab0';

const app = $('#app');
let session = JSON.parse(localStorage.getItem('session') || 'null'), tab = 'bookings', openDay = today();

/* ---------- 登入 ---------- */
function save(s) {
  session = s && { access: s.access_token, refresh: s.refresh_token, exp: Date.now() + s.expires_in * 1000 };
  session ? localStorage.setItem('session', JSON.stringify(session)) : localStorage.removeItem('session');
}
let refreshing;
async function token() {
  if (session.exp - Date.now() < 6e4) {
    refreshing ??= api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh } })
      .then(save).finally(() => { refreshing = null; });
    try { await refreshing; } catch (e) { if (e.status) { save(null); login('登入已過期，請重新登入。'); } throw e; }
  }
  return session.access;
}
async function db(table, query = '', method = 'GET', body) {
  const rows = await api(`/rest/v1/${table}${query && '?' + query}`, { method, body, token: await token(), headers: { Prefer: 'return=representation' } });
  if (method === 'PATCH' && !rows.length) throw new Error('沒有更新到資料，請重新整理後再試。');
  return rows;
}
function login(msg = '') {
  show(app, html`<main class="wrap ticket"><section><h2>預約後台登入</h2><form>
    <label>Email<input name="email" type="email" autocomplete="username" required></label>
    <label>密碼<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="error" role="alert">${msg}</p><button class="btn primary">登入</button></form></section></main>`);
  $('form').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('.primary'); btn.disabled = true;
    try {
      save(await api('/auth/v1/token?grant_type=password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }));
      await start();
    } catch (x) { if ($('.error')) $('.error').textContent = x.message; btn.disabled = false; }
  };
}
async function start() {
  if (!session) return login();
  try {
    if (!await rpc('am_i_admin', {}, await token())) { save(null); return login('這個帳號沒有後台權限。'); }
  } catch (e) {
    if (e.status === 401) { save(null); return login('請重新登入。'); }
    if (!session) return;
    show(app, html`<main class="wrap"><section><p class="error">${e.message}</p><button class="btn primary">重試</button></section></main>`);
    $('button').onclick = start; return;
  }
  const tabs = { bookings: '預約', hours: '開放時段', services: '項目與價格', settings: '設定' };
  show(app, html`<header class="bar"><div class="wrap"><strong>預約後台</strong><span class="row"><a class="btn" href="./" target="_blank">看預約頁</a><button class="btn" id="out">登出</button></span></div></header>
    <div class="wrap"><nav class="tabs" role="tablist">${Object.entries(tabs).map(([k, v]) => html`<button role="tab" data-tab="${k}">${v}</button>`)}</nav><main id="view"></main></div>`);
  $('#out').onclick = async () => { try { await api('/auth/v1/logout', { method: 'POST', token: session.access }); } catch { /* 本機仍會登出 */ } save(null); login(); };
  app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; view(); });
  view();
}

/* ---------- 共用 ---------- */
const views = { bookings, hours, services, settings };
async function view() {
  const current = tab;
  app.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
  try { const render = await views[current](); if (current === tab && $('#view')) render($('#view')); }
  catch (e) { if ($('#view')) show($('#view'), html`<section><p class="error">${e.message}</p></section>`); }
}
let toastTimer;
function toast(m) {
  $('.toast')?.remove(); clearTimeout(toastTimer);
  document.body.insertAdjacentHTML('beforeend', String(html`<div class="toast" role="status">${m}</div>`));
  toastTimer = setTimeout(() => $('.toast')?.remove(), 4000);
}
const act = async (fn, done) => { try { await fn(); toast(done); await view(); } catch (e) { toast(e.message); } };
const onSubmit = (form, fn, done) => { form.onsubmit = async (e) => { e.preventDefault(); const b = $('button:not([type=button])', form); b.disabled = true; await act(() => fn(Object.fromEntries(new FormData(form))), done); b.disabled = false; }; };
// 會影響資料的按鈕要按兩次
const twice = (b, label, fn) => { b.onclick = () => { if (b.dataset.sure) return fn(); b.dataset.sure = 1; b.textContent = label; }; };
const TIMES = [...Array(49)].map((_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const timeSelect = (name, value, from = 0, to = 48) => html`<select name="${name}">${TIMES.slice(from, to + 1).map((t) => html`<option ${t === value ? 'selected' : ''}>${t}</option>`)}</select>`;
const t5 = (t) => t.slice(0, 5);
const range = (f) => { if (f.end <= f.start) throw new Error('結束時間要晚於開始時間。'); return { start_time: f.start, end_time: f.end }; };

/* ---------- 預約 ---------- */
async function bookings() {
  const t = today(), month = t.slice(0, 7), next = addDays(month + '-28', 5).slice(0, 7);
  const [upcoming, past, monthRows, svc, waiting, events] = await Promise.all([
    db('bookings', `ends_at=gte.${new Date().toISOString()}&order=starts_at.asc`),
    db('bookings', `ends_at=lt.${new Date().toISOString()}&order=starts_at.desc&limit=30`),
    db('bookings', `status=eq.confirmed&starts_at=gte.${encodeURIComponent(toIso(month + '-01', '00:00'))}&starts_at=lt.${encodeURIComponent(toIso(next + '-01', '00:00'))}`),
    db('services', 'order=sort.asc'), db('waitlist', `day=gte.${t}&order=day.asc,period.asc,created_at.asc`),
    db('event_requests', `end_day=gte.${t}&order=start_day.asc,created_at.asc`)]);
  const active = svc.filter((s) => s.active);
  const live = upcoming.filter((b) => b.status === 'confirmed');
  const item = (b) => html`<li><div class="${b.status === 'cancelled' ? 'off' : ''}"><p><b>${when(b.starts_at, b.ends_at)}</b>　${b.service_name}${b.parts.length > 0 && `（${b.parts.join('、')}）`}${b.own_supplies != null && html`　<b>${b.own_supplies ? '自備耗材' : '需要準備耗材'}</b>`}${b.price != null && `　${money(b.price)}`}</p>
      <p>${b.customer_name}　${b.phone && html`<a href="tel:${b.phone}">${b.phone}</a>`}${b.line_id && html`　LINE：${b.line_id}`}</p>
      ${b.note && html`<p class="note muted">${b.note}</p>`}
      ${b.status === 'cancelled' && html`<p>${b.cancelled_by === 'customer' ? '客人取消' : '你已取消'}</p>`}</div>
      ${b.status === 'confirmed' && new Date(b.ends_at) > Date.now() && html`<button class="btn ghost" data-cancel="${b.id}">取消</button>`}</li>`;
  return (el) => {
    show(el, html`<section><dl class="stats"><div><dt>接下來的預約</dt><dd>${live.length}</dd></div><div><dt>本月堂數</dt><dd>${monthRows.length}</dd></div>
        <div><dt>本月金額（以單堂價計算）</dt><dd>NT$ ${monthRows.reduce((a, b) => a + (b.price || 0), 0).toLocaleString('en-US')}</dd></div></dl></section>
      <section><h2>接下來</h2>${upcoming.length ? html`<ul class="list">${upcoming.map(item)}</ul>` : html`<p class="muted">還沒有預約。到「開放時段」放上空檔後，客人就能預約。</p>`}
        <p class="muted small">取消後系統不會通知客人，請自行聯絡。</p></section>
      <section><h2>比賽隨隊防護需求</h2><p class="muted">費用請直接和對方談。談妥後，如果會佔用平常的上課時段，請到「開放時段」關閉那幾天。</p>
        ${events.length ? html`<ul class="list">${events.map((r) => html`<li><div><p><b>${md(r.start_day)}（${wd(r.start_day)}）${r.end_day !== r.start_day && `–${md(r.end_day)}（${wd(r.end_day)}）`}</b>　${r.event_name}　隊伍 ${r.team_size} 人</p>
          <p>${r.location}</p><p>${r.contact_name}　<a href="tel:${r.phone}">${r.phone}</a>${r.line_id && `　LINE：${r.line_id}`}</p>${r.note && html`<p class="note muted">${r.note}</p>`}<p class="muted">${r.status === 'new' ? '尚未聯絡' : '已聯絡'}</p></div>
          <div class="row"><button class="btn ghost" data-ev="${r.id}" data-to="${r.status === 'new' ? 'contacted' : 'new'}">${r.status === 'new' ? '標示已聯絡' : '改回未聯絡'}</button><button class="btn ghost" data-evdel="${r.id}">刪除</button></div></li>`)}</ul>` : html`<p>目前沒有隨隊需求。</p>`}</section>
      <section><h2>候補名單</h2><p class="muted">網站上的預約取消後，系統會在 5 分鐘內用 LINE 通知候補的人。老客戶的固定時段取消時，請到「開放時段」的「調整單一日期」加開那段時間，也會自動通知。臨時有事不能上課時，請先到「開放時段」關閉那段時間，再取消預約，才不會誤發通知。</p>
        ${waiting.some((w) => w.status !== 'cancelled') ? html`<ul class="list">${waiting.filter((w) => w.status !== 'cancelled').map((w) => { const s = svc.find((x) => x.id === w.service_id);
          return html`<li><div><p><b>${md(w.day)}（${wd(w.day)}）${['上午', '下午', '晚上'][w.period]}</b>　${s?.name} ${s?.duration_min} 分鐘</p><p>${w.customer_name}　<a href="tel:${w.phone}">${w.phone}</a></p>
            <p class="muted">${w.status === 'notified' ? (w.failed ? 'LINE 通知沒有送達，請改用電話聯絡' : `已用 LINE 通知 ${md(dayOf(w.notified_at))} ${hm(w.notified_at)}`) : w.line_user_id ? '等候中，已綁定 LINE' : '還沒綁定 LINE，收不到通知'}</p></div><button class="btn ghost" data-wait="${w.id}">移除</button></li>`; })}</ul>` : html`<p>目前沒有人候補。</p>`}</section>
      <section><h2>自己新增一筆</h2><p class="muted">客人用 LINE 或電話約的時間登記在這裡，網站就不會再開放同一時段。</p><form class="cols">
        <label>項目<select name="service">${active.map((s) => html`<option value="${s.id}">${s.name}（${s.duration_min} 分）</option>`)}</select></label>
        <label>日期<input type="date" name="day" value="${t}" required></label><label>開始${timeSelect('time', '10:00', 0, 47)}</label>
        <label>姓名<input name="name" maxlength="40" required></label><label>手機（選填）<input name="phone" type="tel" maxlength="20"></label><button class="btn primary">新增</button></form></section>
      ${past.length ? html`<section><h2>最近結束</h2><ul class="list">${past.map(item)}</ul></section>` : ''}`);
    el.querySelectorAll('[data-cancel]').forEach((b) => twice(b, '確定取消', () => act(() => db('bookings', `id=eq.${b.dataset.cancel}`, 'PATCH',
      { status: 'cancelled', cancelled_at: new Date().toISOString(), cancelled_by: 'admin' }), '已取消，時段重新開放')));
    el.querySelectorAll('[data-ev]').forEach((b) => b.onclick = () => act(() => db('event_requests', `id=eq.${b.dataset.ev}`, 'PATCH', { status: b.dataset.to }), '已更新'));
    el.querySelectorAll('[data-evdel]').forEach((b) => twice(b, '確定刪除', () => act(() => db('event_requests', `id=eq.${b.dataset.evdel}`, 'DELETE'), '已刪除')));
    el.querySelectorAll('[data-wait]').forEach((b) => twice(b, '確定移除', () => act(() => db('waitlist', `id=eq.${b.dataset.wait}`, 'DELETE'), '已移除')));
    onSubmit($('form', el), async (f) => {
      const s = svc.find((x) => x.id === +f.service); if (!s) throw new Error('請先新增並啟用一個項目。');
      if (!f.name.trim()) throw new Error('請填寫姓名。');
      const a = new Date(toIso(f.day, f.time));
      await db('bookings', '', 'POST', { service_id: s.id, service_name: s.name, price: s.price, starts_at: a.toISOString(),
        ends_at: new Date(+a + s.duration_min * 6e4).toISOString(), customer_name: f.name.trim(), phone: f.phone.trim(), source: 'admin' });
    }, '已新增');
  };
}

/* ---------- 開放時段 ---------- */
async function hours() {
  const [weekly, ex, svc, [{ off_days: off }]] = await Promise.all([db('weekly_hours', 'order=weekday.asc,start_time.asc'),
    db('date_exceptions', `day=gte.${today()}&order=day.asc,start_time.asc`), db('services', 'active=eq.true&order=duration_min.asc&limit=1'), db('settings', 'id=eq.1')]);
  return (el) => {
    show(el, html`<section><h2>每週固定時段</h2><p class="muted">每週都會自動開放，客人看得到也約得到。</p>
        ${weekly.length ? html`<ul class="list">${weekly.map((w) => html`<li><p><b>星期${'日一二三四五六'[w.weekday]}</b>　${t5(w.start_time)}–${t5(w.end_time)}</p><button class="btn ghost" data-weekly="${w.id}">刪除</button></li>`)}</ul>` : html`<p>還沒有固定時段。</p>`}
        <h3>新增固定時段</h3><form id="weekly" class="row"><label>星期<select name="weekday">${[1, 2, 3, 4, 5, 6, 0].map((d) => html`<option value="${d}">星期${'日一二三四五六'[d]}</option>`)}</select></label>
        <label>從${timeSelect('start', '18:00', 0, 47)}</label><label>到${timeSelect('end', '21:00', 1)}</label><button class="btn primary">新增</button></form></section>
      <section><h2>固定休息日</h2><p class="muted">勾選的日子在網站上顯示「休息」，不能預約也不能候補。臨時要開放某一天，用下面的「加開這段」。</p>
        <form id="off" class="row">${[1, 2, 3, 4, 5, 6, 0].map((d) => html`<label class="check"><input type="checkbox" name="d${d}" ${off.includes(d) ? 'checked' : ''}>星期${'日一二三四五六'[d]}</label>`)}<button class="btn primary">儲存</button></form></section>
      <section><h2>調整單一日期</h2><form id="single" class="row"><label>日期<input type="date" name="day" min="${today()}" value="${openDay}" required></label>
        <label>從${timeSelect('start', '10:00', 0, 47)}</label><label>到${timeSelect('end', '12:00', 1)}</label>
        <button class="btn primary">加開這段</button><button type="button" class="btn ghost" id="close">關閉這段</button><button type="button" class="btn ghost" id="closeday">整天不開放</button></form>
        <h3 id="ptitle"></h3><div id="preview"></div>
        ${ex.length ? html`<h3>已調整的日期</h3><ul class="list">${ex.map((x) => html`<li><p><b>${md(x.day)}（${wd(x.day)}）</b>　${x.kind === 'open' ? '加開' : '關閉'} ${x.start_time ? `${t5(x.start_time)}–${t5(x.end_time)}` : '整天'}</p><button class="btn ghost" data-ex="${x.id}">復原</button></li>`)}</ul>` : ''}</section>`);
    el.querySelectorAll('[data-weekly]').forEach((b) => twice(b, '確定刪除', () => act(() => db('weekly_hours', `id=eq.${b.dataset.weekly}`, 'DELETE'), '已刪除，已成立的預約不受影響')));
    el.querySelectorAll('[data-ex]').forEach((b) => b.onclick = () => act(() => db('date_exceptions', `id=eq.${b.dataset.ex}`, 'DELETE'), '已復原'));
    onSubmit($('#weekly'), (f) => db('weekly_hours', '', 'POST', { weekday: +f.weekday, ...range(f) }), '已開放');
    onSubmit($('#off'), (f) => {
      const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => f[`d${d}`]), busy = days.filter((d) => weekly.some((w) => w.weekday === d));
      if (busy.length) throw new Error(`星期${busy.map((d) => '日一二三四五六'[d]).join('、')}還有每週固定時段，請先刪除再設為休息日。`);
      return db('settings', 'id=eq.1', 'PATCH', { off_days: days });
    }, '已儲存');
    const form = $('#single'), data = () => { const f = Object.fromEntries(new FormData(form)); if (!f.day) throw new Error('請選擇日期。'); return f; };
    const add = (kind) => async () => { const f = data(); await db('date_exceptions', '', 'POST', { day: f.day, kind, ...range(f) }); };
    onSubmit(form, add('open'), '已加開');
    $('#close').onclick = () => act(add('closed'), '已關閉');
    twice($('#closeday'), '確定整天不開放', () => act(async () => {
      const { day } = data();
      await db('date_exceptions', `day=eq.${day}`, 'DELETE');
      await db('date_exceptions', '', 'POST', { day, kind: 'closed', start_time: null, end_time: null });
    }, '這天已不開放，已成立的預約不受影響'));
    const preview = async () => {
      openDay = form.day.value; if (!openDay) return;
      const d = openDay;
      $('#ptitle').textContent = `${md(d)}（${wd(d)}）客人看到的時段`;
      if (!svc.length) return show($('#preview'), html`<p class="muted">沒有啟用中的項目。</p>`);
      try {
        const s = await rpc('get_slots', { p_service_id: svc[0].id, p_from: d, p_to: d });
        if (d !== openDay || !$('#preview')) return;
        show($('#preview'), s.length ? html`<div class="preview">${s.map((t) => html`<span>${hm(t)}</span>`)}</div><p class="muted small">以最短的「${svc[0].name}」為例，較長的項目可選時間會少一些。</p>`
          : html`<p class="muted">這天沒有可預約時段。也可能是太近或太遠，超出「設定」裡的預約範圍。</p>`);
      } catch (e) { show($('#preview'), html`<p class="error">${e.message}</p>`); }
    };
    form.day.onchange = preview; preview();
  };
}

/* ---------- 項目 ---------- */
async function services() {
  const rows = await db('services', 'order=sort.asc,id.asc');
  const fields = (s) => html`<label>名稱<input name="name" maxlength="60" required value="${s.name}"></label>
    <label>時長<select name="duration_min">${[...new Set([30, 60, 90, 120, s.duration_min || 60])].sort((a, b) => a - b).map((m) => html`<option value="${m}" ${m === (s.duration_min || 60) ? 'selected' : ''}>${m} 分鐘</option>`)}</select></label>
    <label>單堂價格（留空顯示「費用請洽詢」）<input name="price" type="number" min="0" step="1" value="${s.price}"></label><label>十堂總價（沒有就留空）<input name="pack10_price" type="number" min="0" step="1" value="${s.pack10_price}"></label><label>排序<input name="sort" type="number" value="${s.sort ?? rows.length + 1}"></label>
    <label class="wide">說明<textarea name="description" rows="2">${s.description}</textarea></label>
    <label class="wide">讓客人選的部位（用頓號分開，不需要就留空。寫法：種類、空格、部位、空格、$價格，例如「白貼 腳踝 $100」。耗材加價不同時寫成「白貼 膝蓋 $200+200」，代表自備 200、沒有自備再加 200）<input name="options" value="${(s.options || []).join('、')}"></label>
    <label class="wide">沒有自備耗材時，每個項目加收多少（部位有另外寫「+金額」的除外，不需要就留空）<input name="supply_fee" type="number" min="0" step="1" value="${s.supply_fee}"></label>
    <label class="check"><input type="checkbox" name="active" ${s.active === false ? '' : 'checked'}>開放預約</label>`;
  const body = (f) => { if (!f.name.trim()) throw new Error('請填寫名稱。'); return { name: f.name.trim(), description: f.description.trim(), duration_min: +f.duration_min, price: f.price === '' ? null : +f.price, pack10_price: f.pack10_price === '' ? null : +f.pack10_price, supply_fee: f.supply_fee === '' ? null : +f.supply_fee, sort: +f.sort, options: [...new Set(f.options.split(/[、,，]/).map((x) => x.trim()).filter(Boolean))], active: !!f.active }; };
  return (el) => {
    show(el, html`<section><h2>項目與價格</h2><p class="muted">修改後只影響新的預約。名稱完全相同的項目，在預約頁會合併成一個，讓客人自己選時間長度。</p></section>
      ${rows.map((s) => html`<section><h3>${s.name}　${s.duration_min} 分鐘</h3><form class="cols" data-id="${s.id}">${fields(s)}<button class="btn primary">儲存</button></form></section>`)}
      <section><h2>新增項目</h2><form class="cols">${fields({})}<button class="btn primary">新增</button></form></section>`);
    el.querySelectorAll('form').forEach((f) => onSubmit(f, (d) => f.dataset.id ? db('services', `id=eq.${f.dataset.id}`, 'PATCH', body(d)) : db('services', '', 'POST', body(d)), '已儲存'));
  };
}

/* ---------- 設定 ---------- */
async function settings() {
  const [s] = await db('settings', 'id=eq.1');
  const text = [['display_name', '顯示名稱'], ['job_title', '職稱（顯示在名稱旁邊）'], ['headline', '名稱下方的介紹（用｜分開）'], ['location_name', '地點名稱'], ['address', '地址'], ['map_url', 'Google 地圖連結（點地址時打開）'], ['line_url', 'LINE 官方帳號連結（https:// 開頭）'], ['line_oa_id', 'LINE 官方帳號 ID（@ 開頭，候補通知用）']];
  const nums = [['deadline_days', '最後預約時間：上課前幾天（0 = 當天）', 0, 14], ['max_days_ahead', '最遠開放幾天內', 1, 90], ['cancel_hours', '上課前幾小時截止線上取消', 0, 168], ['buffer_min', '兩堂之間保留幾分鐘', 0, 120]];
  return (el) => {
    show(el, html`<section><h2>設定</h2><form class="cols"><label class="check wide"><input type="checkbox" name="booking_open" ${s.booking_open ? 'checked' : ''}>開放線上預約（取消勾選會暫停所有新預約）</label>
      <label>最後預約時間：幾點截止${timeSelect('deadline_time', t5(s.deadline_time), 0, 47)}</label>
      ${nums.map(([k, l, a, b]) => html`<label>${l}<input type="number" name="${k}" min="${a}" max="${b}" required value="${s[k]}"></label>`)}
      <label>時段間隔<select name="slot_step_min">${[30, 60].map((m) => html`<option value="${m}" ${m === s.slot_step_min ? 'selected' : ''}>每 ${m} 分鐘</option>`)}</select></label>
      ${text.map(([k, l]) => html`<label>${l}<input name="${k}" value="${s[k]}"></label>`)}<label class="wide">自我介紹（選填）<textarea name="bio" rows="3">${s.bio}</textarea></label><label class="wide">關於我：自我介紹、學歷、證照、經歷（「> 」開頭是大字的一句話，「# 」開頭是標題；第一個標題前的文字是自我介紹，標題後每行一項；空格開頭的會接在上一項下面；項目後面加空格和官網網址，點了就會開啟）<textarea name="profile" rows="16" maxlength="5000">${s.profile}</textarea></label><button class="btn primary">儲存</button></form></section>`);
    onSubmit($('form', el), (f) => {
      if (f.map_url && !f.map_url.startsWith('https://')) throw new Error('地圖連結要以 https:// 開頭。');
      if (f.line_url && !f.line_url.startsWith('https://')) throw new Error('LINE 連結要以 https:// 開頭。');
      f.line_oa_id = f.line_oa_id.trim().toLowerCase();
      if (f.line_oa_id && !/^@[a-z0-9._-]{2,30}$/.test(f.line_oa_id)) throw new Error('LINE 官方帳號 ID 要以 @ 開頭，例如 @123abcde。');
      nums.forEach(([k]) => { f[k] = +f[k]; });
      return db('settings', 'id=eq.1', 'PATCH', { ...f, slot_step_min: +f.slot_step_min, booking_open: !!f.booking_open });
    }, '已儲存');
  };
}
start();
