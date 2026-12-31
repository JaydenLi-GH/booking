import qrcode from './qrcode.js?v=2e930ab0';
import { $, html, show, rpc, today, addDays, wd, weekday, md, hm, ymd, when, money, dayOf, toIso, part as partOf, partsPrice, partsSupply, partGroups } from './common.js?v=2e930ab0';

const main = $('#main');
let site, service, week, slots = [], picked, loadId = 0;

// 沒設定地圖連結時改用門牌搜尋；樓層和括號說明會讓地圖找不到
const mapLink = () => {
  const { address, map_url } = site.settings;
  const url = map_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.replace(/（.*?）|\s*\d+\s*樓/g, ''))}`;
  return html`<a href="${url}" target="_blank" rel="noopener">${address}</a>`;
};
// 「關於我」：「> 」是主張，「# 」是標題，第一個標題前的文字是介紹段落，其餘每行一個項目，空格開頭接在上一項下面（後台設定可改）
// 項目後面可以加官網網址和圖片檔名：「證照名稱 https://… cert.jpg」，點名稱或圖片會開官網
function item(x) {
  const [, text, url, img] = x.match(/^(.*?)(?:\s+(https:\/\/\S+))?(?:\s+([\w-]+\.(?:jpg|png)))?$/);
  const pic = img && html`<img src="${img}" alt="${text}證書" loading="lazy">`;
  return url ? html`<a href="${url}" target="_blank" rel="noopener">${text}${pic}</a>` : html`${text}${pic}`;
}
function aboutMe() {
  const raw = (site.settings.profile || '').split('\n').filter((x) => x.trim()), lines = raw.map((x) => x.trim()), groups = [], intro = [];
  for (const [i, x] of lines.entries()) {
    if (x.startsWith('#')) groups.push([x.replace(/^#+\s*/, ''), []]);
    else if (!x.startsWith('>')) { if (!groups.length) { intro.push(x); continue; } const l = groups.at(-1)[1]; /^\s/.test(raw[i]) && l.length ? l.at(-1).push(x) : l.push([x]); }
  }
  const quote = lines.filter((x) => x.startsWith('>')).map((x) => x.replace(/^>\s*/, ''));
  show($('#profile'), lines.length > 0 && html`<h2>關於我</h2>${quote.map((x) => html`<p class="quote">${x}</p>`)}${intro.map((x) => html`<p class="intro">${x}</p>`)}
    <div class="groups">${groups.map(([t, l]) => html`<div>${t && html`<h3>${t}</h3>`}<ul>${l.map(([x, ...more]) => html`<li>${item(x)}${more.map((m) => html`<small>${m}</small>`)}</li>`)}</ul></div>`)}</div>
    <a class="btn primary" href="#book">查看空檔，線上預約</a>`);
}
function heroAndFoot() {
  const s = site.settings;
  show($('#hero'), html`<h1>${s.display_name}${s.job_title && html` <small>${s.job_title}</small>`}</h1><p class="lead">${s.headline.split('｜').map((x, i, all) => html`<span class="nw">${x}${i < all.length - 1 && '｜'}</span><wbr>`)}</p>
    ${s.bio && html`<p class="bio">${s.bio.split('\n').map((x) => html`<span>${x}</span>`)}</p>`}<p class="place">${s.location_name}<br>${mapLink()}</p>`);
  $('#brand').textContent = s.display_name;
  aboutMe();
  show($('#foot'), html`<p>${s.location_name}　${mapLink()}</p>
    ${s.line_url && html`<p><a href="${s.line_url}" target="_blank" rel="noopener">用 LINE 詢問</a></p>`}
    <p class="muted">本服務為運動評估與訓練，不提供醫療診斷或治療。若有急性傷害或不明疼痛，請先就醫。</p>`);
}

/* ---------- 預約 ---------- */
const PERIODS = [['上午', 0, 12], ['下午', 12, 18], ['晚上', 18, 24]];
const monday = (d) => addDays(d, -((weekday(d) + 6) % 7));
const lastDay = () => addDays(today(), site.settings.max_days_ahead);
const endOf = (t) => +new Date(t) + service.duration_min * 6e4;
const cutTime = () => site.settings.deadline_time.slice(0, 5);
const deadline = (d) => `${ymd(addDays(d, -site.settings.deadline_days))} ${cutTime()}`;
const closed = (d) => Date.now() > +new Date(toIso(addDays(d, -site.settings.deadline_days), cutTime()));
const inCell = (d, p) => slots.filter((t) => dayOf(t) === d && +hm(t).slice(0, 2) >= PERIODS[p][1] && +hm(t).slice(0, 2) < PERIODS[p][2]);

// 依部位計價的項目（貼紮）不顯示分鐘數
const byPart = () => partsPrice(service.options) != null;

function bookingPage(goto) {
  const s = site.settings;
  if (!s.booking_open || !site.services.length) {
    return show(main, html`<section id="book"><h2>目前暫停線上預約</h2><p>請稍後再回來查看${s.line_url ? '，或用 LINE 詢問' : ''}。</p><p><a href="#find">查詢／取消預約</a></p></section>`);
  }
  if (goto) service = site.services.find((x) => x.id === goto.s);
  service ??= site.services[0];
  // 同名的項目合併成一個，讓客人再選時間長度
  const groups = [...site.services.reduce((m, x) => m.set(x.name, [...(m.get(x.name) || []), x]), new Map()).values()];
  const before = s.deadline_days === 0 ? '當天' : s.deadline_days === 1 ? '前一天' : `前 ${s.deadline_days} 天`;
  show(main, html`<section class="book" id="book"><h2>線上預約</h2>
    <div class="services" role="radiogroup" aria-label="項目">${groups.map((g, i) => html`<label class="service">
      <input type="radio" name="service" value="${i}" ${g.includes(service) ? 'checked' : ''}>${g[0].name}<small>${partsPrice(g[0].options) != null ? '依照身體部位計價' : `${g.map((x) => x.duration_min).join('／')} 分鐘`}</small></label>`)}<label class="service"><input type="radio" name="service" value="event">${EVENT}<small>依隊伍人數，費用詳談</small></label></div>
    <div id="durations"></div>
    <p class="about" id="info"></p>
    <p class="rule"><b>最後預約時間</b>上課${before} ${cutTime()}</p>
    <div id="times"></div>
    <p class="muted">已經預約了？<a href="#find">查詢／取消預約</a></p></section>`);
  // 耗材加價和其他部位不同的，另外列出來
  const special = () => service.options.map(partOf).filter((x) => x.supply != null && x.supply !== service.supply_fee).map((x) => `${x.group} ${x.name}加 ${money(x.supply)}`).join('、');
  const about = () => show($('#info'), html`${service.description}<br>${partsPrice(service.options) != null ? partGroups(service.options).map(([g, l]) => html`<b>${g || '部位'}</b>　${l.length > 1 && l.every((x) => x.price === l[0].price) ? `每個部位 ${money(l[0].price)}` : l.map((x) => `${x.name} ${money(x.price)}`).join('、')}<br>`) : ''}${service.supply_fee > 0 && html`沒有自備耗材，每個項目加 ${money(service.supply_fee)}${special() && `（${special()}）`}<br>`}<b>${service.price != null && '單堂 '}${(service.price != null || partsPrice(service.options) == null) && money(service.price)}</b>${service.pack10_price != null && html`　<span class="nw">十堂 ${money(service.pack10_price)}（每堂 ${(service.pack10_price / 10).toLocaleString('en-US')}）</span>`}`);
  const durations = () => {
    const g = groups.find((x) => x.includes(service));
    show($('#durations'), g.length > 1 && html`<fieldset class="durations"><legend>選擇時間長度</legend><div class="opts">${g.map((x) => html`<label class="slot">
      <input type="radio" name="duration" value="${x.id}" ${x === service ? 'checked' : ''}>${x.duration_min} 分鐘　${money(x.price)}</label>`)}</div></fieldset>`);
    main.querySelectorAll('[name=duration]').forEach((r) => r.addEventListener('change', () => {
      service = g.find((x) => x.id === +r.value); about(); loadWeek(true);
    }));
  };
  main.querySelectorAll('[name=service]').forEach((r) => r.addEventListener('change', () => {
    const event = r.value === 'event';
    $('.rule', main).hidden = event;
    show($('#times'), '');
    if (event) return eventForm();
    [service] = groups[+r.value]; durations(); about(); loadWeek(true);
  }));
  durations();
  about();
  // 候補通知信的連結：直接打開那一天的時段
  if (!goto) return loadWeek(true);
  week = monday(goto.d);
  loadWeek().then(() => (inCell(goto.d, goto.p).length ? openForm(goto.d, goto.p) : site.waitlist && !closed(goto.d) && openWait(goto.d, goto.p)));
}

/* ---------- 比賽隨隊防護：登記需求，費用另外談 ---------- */
const EVENT = '比賽隨隊防護';
function eventForm() {
  const s = site.settings, box = $('#times');
  loadId++; box.removeAttribute('aria-busy');
  show($('#durations'), '');
  show($('#info'), html`比賽期間隨隊防護，包含賽前貼紮、場邊處置與賽後恢復。<br><b>費用依隊伍人數有所不同，費用詳談。</b><br>送出需求後，${s.display_name}會主動聯絡你確認內容與報價，雙方談妥才算預約成立。`);
  show(box, html`<form class="event" novalidate>
    <label class="wide"><span>比賽或活動名稱 <i>*</i></span><input name="event" maxlength="80"></label>
    <label><span>開始日期 <i>*</i></span><input name="start" type="date" min="${today()}" max="${addDays(today(), 366)}"></label>
    <label><span>結束日期（只有一天可不填）</span><input name="end" type="date" min="${today()}" max="${addDays(today(), 396)}"></label>
    <label><span>比賽地點 <i>*</i></span><input name="place" maxlength="120" placeholder="縣市與場館"></label>
    <label><span>隊伍人數 <i>*</i></span><input name="size" type="number" inputmode="numeric" min="1" max="500" placeholder="例如 15"></label>
    <label><span>聯絡人姓名 <i>*</i></span><input name="name" autocomplete="name" maxlength="40"></label>
    <label><span>手機 <i>*</i></span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0912345678" maxlength="20"></label>
    <label class="wide">LINE ID（選填）<input name="line" maxlength="60" autocapitalize="off"></label>
    <label class="wide">運動項目、每天時間或其他需求（選填）<textarea name="note" maxlength="500" rows="3"></textarea></label>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label class="check wide"><input type="checkbox" name="ok"><span>我同意${s.display_name}將以上資料用於聯繫、報價與防護規劃，並可隨時要求查詢、更正或刪除。</span></label>
    <p class="error wide" role="alert" hidden></p>
    <button class="btn primary wide">送出需求</button></form>`);
  const form = $('form', box), err = $('.error', box), btn = $('.primary', box);
  form.start.onchange = () => { form.end.min = form.start.value || today(); };
  form.onsubmit = async (e) => {
    e.preventDefault(); err.hidden = true;
    const f = Object.fromEntries(new FormData(form));
    const fail = (m, k) => { err.textContent = m; err.hidden = false; k ? form[k].focus() : err.scrollIntoView({ block: 'nearest' }); };
    if (f.website) return;
    for (const [k, l] of [['event', '比賽或活動名稱'], ['start', '開始日期'], ['place', '比賽地點'], ['size', '隊伍人數'], ['name', '聯絡人姓名'], ['phone', '手機']])
      if (!f[k].trim()) return fail(`請填寫${l}。`, k);
    if (!Number.isInteger(+f.size)) return fail('隊伍人數請填整數。', 'size');
    if (!f.ok) return fail('請勾選同意個人資料的使用方式。');
    btn.disabled = true; btn.textContent = '送出中…';
    try {
      await rpc('create_event_request', { p_event: f.event, p_start: f.start, p_end: f.end || null, p_location: f.place, p_team_size: +f.size, p_name: f.name, p_phone: f.phone, p_line_id: f.line, p_note: f.note, p_consent: true });
      if (!form.isConnected) return;
      show(box, html`<div class="ticket" id="sent" tabindex="-1"><h3>需求已送出</h3><p class="summary"><b>${f.event}</b><br>${ymd(f.start)}${f.end && f.end !== f.start && ` – ${ymd(f.end)}`}<br>${f.place}<br>隊伍 ${+f.size} 人<br>${f.name}　${f.phone}</p>
        <p>${s.display_name}會用電話${f.line && '或 LINE '}聯絡你，討論內容與費用。談妥後才算預約成立。</p></div>`);
      $('#sent').focus(); $('#book').scrollIntoView();
    } catch (x) { fail(x.message); btn.disabled = false; btn.textContent = '送出需求'; }
  };
}

async function loadWeek(seek) {
  const box = $('#times'), id = ++loadId;
  if (!box.children.length) show(box, html`<p class="muted">正在查看空檔…</p>`);
  box.setAttribute('aria-busy', 'true');
  try {
    // 換項目時直接跳到最近有空檔的那一週
    const got = await rpc('get_slots', { p_service_id: service.id, p_from: seek ? today() : week, p_to: seek ? addDays(today(), 62) : addDays(week, 6) });
    if (id !== loadId) return;
    if (seek) week = monday(got.length ? dayOf(got[0]) : today());
    slots = got.filter((t) => dayOf(t) >= week && dayOf(t) <= addDays(week, 6));
    renderWeek(seek && !got.length);
  } catch (e) {
    if (id !== loadId) return;
    show(box, html`<p class="error">${e.message}</p><button class="btn ghost" id="retry">重新載入</button>`);
    $('#retry').onclick = () => loadWeek(seek);
  }
  box.removeAttribute('aria-busy');
}
function renderWeek(none) {
  const box = $('#times'), days = [...Array(7)].map((_, i) => addDays(week, i));
  show(box, html`<div class="week-nav"><button class="btn nav" id="prev" ${week <= monday(today()) ? 'disabled' : ''}>&lt; 上一週</button>
      <button class="btn nav" id="next" ${addDays(week, 7) > lastDay() ? 'disabled' : ''}>下一週 &gt;</button></div>
    <table class="week"><thead><tr><td></td>${days.map((d) => html`<th scope="col" class="${weekday(d) % 6 ? '' : 'hol'}">週${wd(d)}<span>${md(d)}</span></th>`)}</tr></thead>
    <tbody>${PERIODS.map(([label], p) => html`<tr><th scope="row">${label}</th>${days.map((d) => {
      const n = inCell(d, p).length, at = `${md(d)} 週${wd(d)} ${label}`;
      if (n) return html`<td><button class="pill" data-d="${d}" data-p="${p}" aria-label="${at}，${n} 個時段可預約">可預約</button></td>`;
      if (d < today() || d > lastDay()) return html`<td></td>`;
      if (site.settings.off_days?.includes(weekday(d))) return html`<td class="over">休息</td>`;
      if (closed(d)) return html`<td class="over">已截止</td>`;
      // 沒開放的時段是固定留給老客戶的，所以一律是額滿
      if (!site.waitlist) return html`<td class="over">預約額滿</td>`;
      return html`<td><button class="wait" data-d="${d}" data-p="${p}" aria-label="${at}，預約額滿，可登記候補">預約額滿</button></td>`;
    })}</tr>`)}</tbody></table>
    ${site.waitlist && html`<p class="muted small">「預約額滿」也可以點：登記候補後，有人取消時會用 LINE 通知你。</p>`}
    ${none ? html`<p>接下來 ${site.settings.max_days_ahead} 天沒有「${service.name}」的空檔${site.settings.line_url ? '，可以用 LINE 詢問' : ''}。</p>` : !slots.length && html`<p>這週沒有空檔，請看其他週。</p>`}`);
  $('#prev').onclick = () => { week = addDays(week, -7); loadWeek(); };
  $('#next').onclick = () => { week = addDays(week, 7); loadWeek(); };
  box.querySelectorAll('.pill').forEach((b) => b.onclick = () => openForm(b.dataset.d, +b.dataset.p));
  box.querySelectorAll('.wait').forEach((b) => b.onclick = () => openWait(b.dataset.d, +b.dataset.p));
}

/* ---------- 候補 ---------- */
function openWait(d, p) {
  const s = site.settings;
  $('dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-labelledby', 'dt');
  show(dlg, html`<form novalidate>
    <header><h2 id="dt">候補通知</h2><p>${ymd(d)} 週${wd(d)} ${PERIODS[p][0]}</p><p class="muted">${service.name} ${!byPart() && html`<span class="nw">${service.duration_min} 分鐘</span>`}</p></header>
    <p class="wide">這個時段已約滿。有人取消時會用 LINE 通知你，收到後請盡快預約：同時段的候補者會一起收到通知，先完成預約的人優先。</p>
    <label><span>姓名 <i>*</i></span><input name="name" autocomplete="name" maxlength="40" required></label>
    <label><span>手機 <i>*</i></span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0912345678" maxlength="20" required></label>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label class="check wide"><input type="checkbox" name="ok"><span>我同意${s.display_name}將以上資料用於候補通知與預約聯繫，並可隨時要求查詢、更正或刪除。</span></label>
    <p class="error wide" role="alert" hidden></p>
    <div class="actions wide"><button type="button" class="btn ghost" id="close">返回</button><button class="btn primary">下一步：綁定 LINE</button></div></form>`);
  document.body.append(dlg);
  const form = $('form', dlg), err = $('.error', dlg), btn = $('.primary', dlg);
  const fail = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };
  $('#close', dlg).onclick = () => dlg.close();
  dlg.onclose = () => dlg.remove();
  form.onsubmit = async (e) => {
    e.preventDefault(); err.hidden = true;
    const f = Object.fromEntries(new FormData(form));
    if (f.website) return;
    if (!f.name.trim()) { fail('請填寫姓名。'); return form.name.focus(); }
    if (!f.ok) return fail('請勾選同意個人資料的使用方式。');
    btn.disabled = true; btn.textContent = '登記中…';
    try {
      const token = await rpc('join_waitlist', { p_service_id: service.id, p_day: d, p_period: p, p_name: f.name, p_phone: f.phone, p_consent: true });
      dlg.close(); location.hash = `w=${token}`;
    } catch (x) {
      if (x.raw?.includes('HAS_SLOTS')) loadWeek();
      fail(x.message); btn.disabled = false; btn.textContent = '下一步：綁定 LINE';
    }
  };
  dlg.showModal();
}
// 還沒綁定時每 4 秒檢查一次，客人從 LINE 回來就會看到完成
function watchLink(token) {
  setTimeout(async () => {
    if (location.hash !== `#w=${token}`) return;
    const w = document.hidden ? null : await rpc('get_waitlist', { p_token: token }).catch(() => null);
    if (location.hash !== `#w=${token}`) return;
    if (w?.linked || (w && w.status !== 'waiting')) waitPage(token); else watchLink(token);
  }, 4000);
}
function drawQr(cv, text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), k = 6, m = 4, g = cv.getContext('2d');
  cv.width = cv.height = (n + m * 2) * k;
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + m) * k, (y + m) * k, k, k);
}
async function waitPage(token) {
  show(main, html`<p class="muted">載入中…</p>`);
  let w;
  try { w = await rpc('get_waitlist', { p_token: token }); } catch { w = null; }
  if (!w) return show(main, html`<section><h2>找不到這筆候補</h2><p>請確認連結是否完整。</p><a class="btn primary" href="#">回預約頁</a></section>`);
  const bind = w.status === 'waiting' && !w.linked, oa = site.settings.line_oa_id;
  const title = bind ? '還差一步：綁定 LINE' : { waiting: '候補登記完成', notified: '已送出候補通知', cancelled: '已取消候補' }[w.status];
  // LINE 的聊天連結只支援手機，電腦上會被帶到 LINE 官網，所以電腦改用 QR Code
  const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const chat = `https://line.me/R/oaMessage/${encodeURIComponent(oa)}/?${encodeURIComponent(`候補 ${w.code}`)}`, friend = `https://line.me/R/ti/p/${encodeURIComponent(oa)}`;
  show(main, html`<section class="ticket"><h2>${title}</h2>
    <p class="summary"><b>${ymd(w.day)}（${wd(w.day)}）${PERIODS[w.period][0]}</b><br>${w.service_name}${w.duration_min != null && `　${w.duration_min} 分鐘`}</p>
    ${bind && phone && html`<p>按下面的按鈕，會打開 LINE 並帶好候補碼，<b>按傳送</b>就完成綁定。</p>
    <a class="btn line" href="${chat}">用 LINE 接收通知</a>
    <p>LINE 沒有打開？請先<a href="${friend}" target="_blank" rel="noopener">加入好友 ${oa}</a>，再把候補碼貼到聊天室傳送。</p>`}
    ${bind && !phone && html`<p>請用<b>手機</b>掃描 QR Code，會打開 LINE 並帶好候補碼，<b>按傳送</b>就完成綁定。</p>
    <canvas class="qr" role="img" aria-label="打開 LINE 傳送候補碼的 QR Code"></canvas>
    <p>也可以在 LINE 加入好友 <b>${oa}</b>，再傳送候補碼。</p>`}
    ${bind && html`<p class="copy"><b class="code">候補 ${w.code}</b><button class="btn ghost" id="copy">複製候補碼</button></p>
    <p class="muted small">請在 24 小時內完成，否則這筆候補會自動取消。</p>`}
    ${w.status === 'waiting' && !bind && html`<p>有人取消時會用 LINE 通知你。候補不等於預約成功，收到通知後還要再完成預約。</p>`}
    <div class="row"><a class="btn ${bind ? 'ghost' : 'primary'}" href="#">回預約頁</a>${w.status === 'waiting' && html`<button class="btn ghost" id="leave">取消候補</button>`}</div><p class="error" role="alert" hidden></p></section>`);
  if (bind) {
    watchLink(token);
    if (!phone) drawQr($('.qr'), chat);
    $('#copy').onclick = async (e) => {
      try { await navigator.clipboard.writeText(`候補 ${w.code}`); e.target.textContent = '已複製'; }
      catch { getSelection().selectAllChildren($('.code')); }
    };
  }
  const b = $('#leave');
  if (b) b.onclick = async () => {
    b.disabled = true;
    try { await rpc('leave_waitlist', { p_token: token }); waitPage(token); }
    catch (x) { const e = $('.error'); e.textContent = x.message; e.hidden = false; b.disabled = false; }
  };
}

function openForm(d, p) {
  const s = site.settings; picked = null;
  $('dialog')?.remove();
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-labelledby', 'dt');
  show(dlg, html`<form novalidate>
    <header><h2 id="dt">${s.display_name}</h2><p>${ymd(d)} 週${wd(d)}</p><p class="muted">${service.name} ${!byPart() && html`<span class="nw">${service.duration_min} 分鐘</span>`} <span class="nw" id="price"></span></p></header>
    <div class="pick wide"><b>時段</b><div id="opts" class="opts"></div></div>
    ${partGroups(service.options).map(([g, l]) => html`<fieldset class="pick wide"><legend>${g || '部位'}（選填，可複選）</legend><div class="opts">${l.map((x) => html`<label class="slot"><input type="checkbox" name="part" value="${x.value}">${x.name}${x.price != null && html` <small>$${x.price}</small>`}</label>`)}</div></fieldset>`)}
    <div id="sides" class="wide" hidden></div>
    <label><span>姓名 <i>*</i></span><input name="name" autocomplete="name" maxlength="40" required></label>
    <label><span>手機 <i>*</i></span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0912345678" maxlength="20" required></label>
    <label class="wide">LINE ID（選填）<input name="line" maxlength="60" autocapitalize="off"></label>
    <label class="wide">運動項目、目標或備註（選填）<textarea name="note" maxlength="500" rows="3"></textarea></label>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label class="check wide"><input type="checkbox" name="ok"><span>我同意${s.display_name}將以上資料用於預約聯繫與課程準備，並可隨時要求查詢、更正或刪除。</span></label>
    <p class="deadline wide"><b>最後預約時間</b>${deadline(d)}</p>
    <p class="error wide" role="alert" hidden></p>
    <div class="actions wide"><button type="button" class="btn ghost" id="close">返回</button><button class="btn primary">確認預約</button></div></form>`);
  document.body.append(dlg);
  const form = $('form', dlg), err = $('.error', dlg), btn = $('.primary', dlg);
  const options = () => {
    const list = inCell(d, p);
    if (!list.includes(picked)) picked = list.length === 1 ? list[0] : null;
    show($('#opts', dlg), list.length ? list.map((t) => html`<label class="slot"><input type="radio" name="t" value="${t}" ${t === picked ? 'checked' : ''}>${hm(t)} ~ ${hm(endOf(t))}</label>`)
      : html`<p>這個時段已約滿，請返回改選其他時間。</p>`);
    dlg.querySelectorAll('[name=t]').forEach((r) => r.onchange = () => { picked = r.value; });
  };
  options();
  // 選好部位後再選單側或雙側；下背這類中間的部位不用選
  const both = new Set(), noSide = /背|腰|頸|脖|腹|胸/;
  const chosen = () => new FormData(form).getAll('part').map((o) => (both.has(o) ? `${o} 雙側` : o));
  let own = null; // 是否自備耗材；沒有自備時每個項目加價，雙側算兩份
  const showSides = () => {
    const list = new FormData(form).getAll('part').map(partOf).filter((x) => x.price != null && !noSide.test(x.name));
    const count = chosen().length, ask = count > 0 && service.supply_fee != null;
    $('#sides', dlg).hidden = !list.length && !ask;
    show($('#sides', dlg), html`${list.map((x) => html`<fieldset class="side"><legend>${x.group} ${x.name}</legend>${[['單側', 1], ['雙側', 2]].map(([l, n]) => html`<label class="slot"><input type="radio" name="side:${x.value}" value="${n}" ${both.has(x.value) === (n === 2) ? 'checked' : ''}>${l} <small>$${x.price * n}</small></label>`)}</fieldset>`)}${ask && html`<fieldset class="side"><legend>耗材 <i>*</i></legend>${[['自備耗材', true], ['沒有自備', false]].map(([l, v]) => html`<label class="slot"><input type="radio" name="own" value="${v ? 'yes' : 'no'}" ${own === v ? 'checked' : ''}>${l}${!v && html` <small id="add"></small>`}</label>`)}</fieldset>`}`);
    $('#sides', dlg).querySelectorAll('[name=own]').forEach((r) => r.onchange = () => { own = r.value === 'yes'; showPrice(); });
    $('#sides', dlg).querySelectorAll('[name^="side:"]').forEach((r) => r.onchange = () => { both[r.value === '2' ? 'add' : 'delete'](r.name.slice(5)); showPrice(); });
  };
  const showPrice = () => {
    const base = partsPrice(chosen()), sum = base == null ? null : base + (own === false ? partsSupply(chosen(), service.supply_fee) : 0);
    const add = $('#add', dlg);
    if (add) add.textContent = `+$${partsSupply(chosen(), service.supply_fee)}`;
    $('#price', dlg).textContent = sum != null ? `合計 ${money(sum)}${service.supply_fee > 0 && own === null ? ' 起' : ''}` : service.price == null && partsPrice(service.options) != null ? '依部位計價' : money(service.price);
  };
  form.querySelectorAll('[name=part]').forEach((c) => c.onchange = () => { if (!c.checked) both.delete(c.value); showSides(); showPrice(); }); showPrice();
  const fail = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };
  $('#close', dlg).onclick = () => dlg.close();
  dlg.onclose = () => dlg.remove();
  form.onsubmit = async (e) => {
    e.preventDefault(); err.hidden = true;
    const f = Object.fromEntries(new FormData(form));
    if (f.website) return;
    if (!picked) return fail('請選擇時段。');
    if (chosen().length && service.supply_fee != null && own === null) return fail('請選擇是否自備耗材。');
    if (!f.name.trim()) { fail('請填寫姓名。'); return form.name.focus(); }
    if (!f.ok) return fail('請勾選同意個人資料的使用方式。');
    btn.disabled = true; btn.textContent = '預約中…';
    try {
      const token = await rpc('create_booking', { p_service_id: service.id, p_starts_at: picked, p_name: f.name, p_phone: f.phone, p_line_id: f.line, p_note: f.note, p_consent: true, p_parts: chosen(), ...(chosen().length && service.supply_fee != null ? { p_own_supplies: own } : {}) });
      sessionStorage.setItem('new', token);
      dlg.close(); location.hash = `b=${token}`;
    } catch (x) {
      if (x.raw?.includes('SLOT_TAKEN')) { await loadWeek(); if (dlg.isConnected) options(); }
      fail(x.message); btn.disabled = false; btn.textContent = '確認預約';
    }
  };
  dlg.showModal();
}

/* ---------- 查詢預約：沒存連結時用手機和姓名找回 ---------- */
function findPage() {
  const s = site.settings;
  show(main, html`<section id="find"><h2>查詢／取消預約</h2>
    <p>請填寫預約時留的手機和姓名，會列出還沒上課的預約。上課 ${s.cancel_hours} 小時前可以自行取消。</p>
    <form class="event" novalidate>
      <label><span>手機 <i>*</i></span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0912345678" maxlength="20"></label>
      <label><span>姓名 <i>*</i></span><input name="name" autocomplete="name" maxlength="40"></label>
      <p class="error wide" role="alert" hidden></p>
      <button class="btn primary wide">查詢</button></form>
    <div id="found" aria-live="polite"></div></section>`);
  const form = $('form', main), err = $('.error', form), btn = $('.primary', form), box = $('#found');
  form.onsubmit = async (e) => {
    e.preventDefault(); err.hidden = true; show(box, '');
    const fail = (m, k) => { err.textContent = m; err.hidden = false; if (k) form[k].focus(); };
    const phone = form.phone.value, name = form.elements.name.value;
    if (!phone.trim()) return fail('請填寫手機。', 'phone');
    if (!name.trim()) return fail('請填寫姓名。', 'name');
    btn.disabled = true; btn.textContent = '查詢中…';
    try {
      const list = await rpc('find_bookings', { p_phone: phone, p_name: name });
      show(box, list.length ? html`<h3>還沒上課的預約</h3><ul class="found">${list.map((b) => html`<li><span><b>${when(b.starts_at, b.ends_at)}</b><br>${b.service_name}</span><a class="btn ghost" href="#b=${b.token}">查看／取消</a></li>`)}</ul>`
        : html`<p><b>查不到還沒上課的預約。</b><br>請確認手機和姓名與預約時填的相同；已上課或已取消的不會列出。</p>`);
    } catch (x) { fail(x.message); }
    btn.disabled = false; btn.textContent = '查詢';
  };
}

/* ---------- 我的預約 ---------- */
async function managePage(token) {
  show(main, html`<p class="muted">載入中…</p>`);
  let b;
  try { b = await rpc('get_booking', { p_token: token }); } catch { b = null; }
  if (!b) return show(main, html`<section><h2>找不到這筆預約</h2><p>請確認連結是否完整，或用手機和姓名查詢。</p><a class="btn primary" href="#find">查詢預約</a></section>`);
  const s = site.settings, fresh = sessionStorage.getItem('new') === token, off = b.status === 'cancelled';
  const g = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
  const cal = 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: `${b.service_name}（${s.display_name}）`,
    dates: `${g(b.starts_at)}/${g(b.ends_at)}`, location: `${s.location_name} ${s.address}` });
  show(main, html`<section class="ticket"><h2>${off ? '這筆預約已取消' : fresh ? '預約完成' : '你的預約'}</h2>
    <p class="summary"><b>${when(b.starts_at, b.ends_at)}</b><br>${b.service_name}　${money(b.price)}<br>${b.parts.length > 0 && html`部位：${b.parts.join('、')}<br>`}${b.own_supplies != null && html`耗材：${b.own_supplies ? '自備' : '沒有自備，由現場提供'}<br>`}${b.customer_name}<br>${s.location_name}，${mapLink()}</p>
    ${off ? html`<a class="btn primary" href="#">重新預約</a>` : html`
      <p>請穿好活動的運動服裝；第一次來請提早 5–10 分鐘到。</p>
      <p>請把這一頁的連結存起來，之後可以用它查看或取消；忘了存，也能從上方「查詢預約」找回。</p>
      <div class="row"><button class="btn primary" id="copy">複製連結</button><a class="btn ghost" href="${cal}" target="_blank" rel="noopener">加入 Google 日曆</a></div>
      ${b.can_cancel ? html`<button class="btn text" id="cancel">取消預約</button>`
        : html`<p class="muted">已超過線上取消期限，如需更動請直接聯絡${s.display_name}。</p>`}
      <p class="error" role="alert" hidden></p>`}</section>`);
  if (off) return;
  $('#copy').onclick = async (e) => {
    try { await navigator.clipboard.writeText(location.href); e.target.textContent = '已複製'; } catch { prompt('請複製這個連結', location.href); }
  };
  const c = $('#cancel');
  if (c) c.onclick = async () => {
    if (!c.dataset.sure) { c.dataset.sure = 1; c.textContent = '再按一次，確定取消這筆預約'; return; }
    c.disabled = true;
    try { await rpc('cancel_booking', { p_token: token }); managePage(token); }
    catch (x) { const e = $('.error'); e.textContent = x.message; e.hidden = false; c.disabled = false; }
  };
}

function route() {
  const token = location.hash.match(/^#b=([0-9a-f-]{36})$/i)?.[1];
  const wasHome = $('#book', main);
  $('dialog')?.close();
  const wait = location.hash.match(/^#w=([0-9a-f-]{36})$/i)?.[1];
  const go = location.hash.match(/^#go=(\d{4}-\d\d-\d\d)\.([0-2])\.(\d+)$/);
  const find = location.hash === '#find', home = !token && !wait && !find;
  // 查詢、查看預約與候補時不顯示照片和自我介紹
  $('#about').hidden = !home;
  $('#profile').hidden = !home || !site.settings.profile;
  // 已經在首頁時，選單只捲動，不重設客人選好的項目
  const jump = () => { const id = location.hash.slice(1); if (id === 'about' || id === 'book') $(`#${id}`).scrollIntoView(); };
  if (home && !go && wasHome) return jump();
  loadId++;
  if (token) { managePage(token); scrollTo(0, 0); }
  else if (find) { findPage(); scrollTo(0, 0); }
  else if (wait) { waitPage(wait); scrollTo(0, 0); }
  else { bookingPage(go && { d: go[1], p: +go[2], s: +go[3] }); go ? $('#book').scrollIntoView() : jump(); }
}
async function start() {
  try { site = await rpc('get_site'); heroAndFoot(); addEventListener('hashchange', route); route(); }
  catch (e) {
    show(main, html`<section><p class="error">${e.message}</p><button class="btn primary" id="retry">重新載入</button></section>`);
    $('#retry').onclick = start;
  }
}
start();
