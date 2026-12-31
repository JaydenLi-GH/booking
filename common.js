import { API, KEY } from './config.js?v=d9a2ce8e';

// html`` 會自動跳脫所有插入的文字，避免客人輸入的內容被當成程式執行
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join('')
  : v === false ? '' : String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const html = (parts, ...vals) => new Safe(parts.reduce((a, p, i) => a + esc(vals[i - 1]) + p));
export const $ = (s, root = document) => root.querySelector(s);
export const show = (el, content) => { el.innerHTML = esc(content); };

const MESSAGES = {
  SLOT_TAKEN: '這個時段剛被預約或已關閉，請改選其他時段。',
  BAD_PHONE: '手機號碼格式不對，請填 09 開頭的 10 碼。',
  BAD_NAME: '請填寫姓名。',
  TOO_LONG: '填寫的內容太長，請縮短一些。',
  TOO_MANY_BOOKINGS: '這支手機已有 2 筆還沒上課的預約，完成或取消後才能再約。可到上方「查詢預約」查看。',
  BUSY: '目前預約人數較多，請稍後再試。',
  CANNOT_CANCEL: '已超過線上取消期限，或這筆預約已取消。',
  BAD_PARTS: '部位選項已更新，請重新整理頁面再選一次。',
  SUPPLIES_REQUIRED: '請選擇是否自備耗材。',
  HAS_SLOTS: '這個時段現在有空檔了，請返回直接預約。',
  ALREADY_WAITING: '這支手機已經登記過這個時段的候補。',
  TOO_MANY_WAITING: '每人最多同時候補 5 個時段。',
  WAITLIST_CLOSED: '這個時段已截止，無法再候補。',
  BAD_EVENT: '請填寫比賽或活動名稱。',
  BAD_DATES: '請確認比賽日期：從今天起一年內，結束日不能早於開始日，最長 31 天。',
  BAD_LOCATION: '請填寫比賽地點。',
  BAD_TEAM_SIZE: '隊伍人數請填 1 到 500。',
  TOO_MANY_REQUESTS: '這支手機今天已經登記 3 筆，請明天再試。',
  TOO_MANY_LOOKUPS: '查詢次數過多，請一小時後再試，或直接使用預約完成時的連結。',
  EVENT_CLOSED: '目前暫停線上預約，請稍後再試。',
  SERVICE_NOT_FOUND: '這個項目目前沒有開放，請重新整理頁面。',
  bookings_no_overlap: '這段時間已有其他預約。',
  'Invalid login credentials': 'Email 或密碼不正確。',
};
export async function api(path, { method = 'GET', body, token, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(API + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers } });
  } catch { throw new Error('連線失敗，請檢查網路後再試一次。'); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* 非 JSON 的錯誤頁 */ }
  if (!res.ok) {
    const raw = data?.message || data?.msg || data?.error_description || '';
    const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
    throw Object.assign(new Error(key ? MESSAGES[key] : '系統暫時無法處理，請稍後再試。'), { status: res.status, raw });
  }
  return data;
}
export const rpc = (name, body = {}, token) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body, token });

// 一律以台灣時間計算與顯示
const TZ = 'Asia/Taipei', WD = '日一二三四五六';
export const dayOf = (t) => new Date(+new Date(t) + 8 * 36e5).toISOString().slice(0, 10);
export const today = () => dayOf(Date.now());
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = (d) => new Date(d + 'T00:00Z').getUTCDay();
export const wd = (d) => WD[weekday(d)];
export const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
export const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const when = (a, b) => `${md(dayOf(a))}（${wd(dayOf(a))}）${hm(a)}–${hm(b)}`;
// 部位寫成「白貼 腳踝 $100」或「白貼 膝蓋 $200+200」：種類、名稱、價格、沒有自備耗材時加多少（名稱以外都可省略）
export const part = (o) => {
  const [, text, price, supply] = o.match(/^(.*?)(?:\s*\$(\d+)(?:\+(\d+))?)?$/), i = text.indexOf(' ');
  return { value: o, group: i > 0 ? text.slice(0, i) : '', name: text.slice(i + 1), price: price ? +price : null, supply: supply ? +supply : null };
};
// 沒有自備耗材時總共加多少；fee 是沒有另外設定的部位用的金額
export const partsSupply = (list, fee) => list.reduce((a, o) => {
  const two = o.endsWith(' 雙側');
  return a + (part(two ? o.slice(0, -3) : o).supply ?? fee ?? 0) * (two ? 2 : 1);
}, 0);
// 選好的部位後面可以加「 雙側」，價格算兩份
export const partsPrice = (list) => {
  const p = list.map((o) => (o.endsWith(' 雙側') ? [part(o.slice(0, -3)).price, 2] : [part(o).price, 1])).filter(([x]) => x != null);
  return p.length ? p.reduce((a, [x, n]) => a + x * n, 0) : null;
};
export const partGroups = (list) => { const g = new Map(); list.map(part).forEach((x) => g.set(x.group, [...(g.get(x.group) || []), x])); return [...g]; };
export const money = (p) => p == null ? '費用請洽詢' : `NT$ ${p.toLocaleString('en-US')}`;
export const ymd = (d) => d.replaceAll('-', '/');
export const toIso = (d, t) => `${d}T${t}:00+08:00`;
