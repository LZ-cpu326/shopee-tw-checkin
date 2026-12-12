// 純邏輯，不碰 chrome API：背景程式、popup 和測試共用。
//
// 狀態（state）：
//   checkedOn  今天簽好了的那一天（YYYY-MM-DD）          ← storage.local
//   history    最近的結果 [{ at, status, detail }]，新的在前 ← storage.local
//   last       最後一次的結果代碼                         ← storage.local
//   round      { day, count }：這一輪自動試了幾次         ← storage.session
// round 放在 storage.session：Chrome 每次重開都會清空，所以每次開 Chrome 自然是新的一輪，
// 換一天時 day 對不上也從 0 算起。

export const COINS_PAGE = 'https://shopee.tw/shopee-coins';
export const WAKE_ALARM = 'wake';
export const CHECKIN_NOW = 'checkin-now'; // popup 傳給背景程式的訊息
export const KEYS = ['checkedOn', 'history', 'last']; // 存在 storage.local 的欄位
export const RETRY_LIMIT = 3;
export const RETRY_GAP_MIN = 60;
export const HISTORY_SIZE = 30;
const START_MIN = 2; // 每天 00:02 開始。00:00–00:02 蝦皮可能還沒換日，還顯示昨天的「明天再來」

const SUCCESS = ['done', 'already'];

export const MESSAGES = {
  done: '簽到成功',
  already: '今天已經簽過了',
  clicked: '按了簽到，但沒看到完成畫面（等一下會再確認）',
  login: '蝦皮登出了，請自己登入一次',
  verify: '蝦皮要求驗證，請打開蝦幣頁自己處理',
  notfound: '頁面上找不到簽到按鈕（蝦皮可能改版了）',
  timeout: '頁面載入太久',
  error: '發生錯誤'
};

const pad = (n) => String(n).padStart(2, '0');

// 本地時區的日期 YYYY-MM-DD
export function dayOf(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 本地時區的 YYYY-MM-DD HH:MM:SS
export function stampOf(d = new Date()) {
  return `${dayOf(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const tooEarly = (d = new Date()) => d.getHours() * 60 + d.getMinutes() < START_MIN;

export const doneOn = (state, now = new Date()) => state.checkedOn === dayOf(now);

const usedToday = (state, day) => (state.round?.day === day ? state.round.count : 0);

// 自動簽到現在該休息的理由：'done' 今天簽好了、'early' 還沒到 00:02、'limit' 這輪試滿了；不用休息回傳 null
function restReason(state, now) {
  const day = dayOf(now);
  if (state.checkedOn === day) return 'done';
  if (tooEarly(now)) return 'early';
  if (usedToday(state, day) >= RETRY_LIMIT) return 'limit';
  return null;
}

// 今天的 00:02；已經過了就是明天的 00:02
export function nextStart(now = new Date()) {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, START_MIN);
  if (t <= now) t.setDate(t.getDate() + 1);
  return t.getTime();
}

// 分頁停在登入頁回傳 'login'，停在驗證頁回傳 'verify'，其他回傳 null。
// 蝦皮登出時有時會導到 /verify/...?is_logged_in=false，這種算登入問題。
export function pageProblem(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.pathname.startsWith('/buyer/login')) return 'login';
  if (u.pathname.startsWith('/verify/')) return u.searchParams.get('is_logged_in') === 'false' ? 'login' : 'verify';
  return null;
}

// 這次要不要去簽。manual＝使用者按「立即簽到」：不看今天簽過沒、時間和次數，也不算進自動次數。
// 回傳 { go: false, why } 或 { go: true, day, patch }，patch 要在出發前寫進 storage。
export function decide(state, { manual = false, now = new Date() } = {}) {
  const day = dayOf(now);
  if (manual) return { go: true, day, patch: {} };
  const why = restReason(state, now);
  if (why) return { go: false, why };
  return { go: true, day, patch: { round: { day, count: usedToday(state, day) + 1 } } };
}

// 一次結果要寫進 storage 的內容。day 是出發那天。
// 23:59 出發、過了午夜才讀到「明天再來」，那是昨天的畫面，不能算今天簽好了。
export function afterRun(state, result, { day, now = new Date() } = {}) {
  const entry = { at: stampOf(now), status: result.status, detail: result.detail || '' };
  const patch = { history: [entry, ...(state.history || [])].slice(0, HISTORY_SIZE), last: result.status };
  if (SUCCESS.includes(result.status) && day === dayOf(now) && !tooEarly(now)) patch.checkedOn = day;
  return patch;
}

// 下次什麼時候醒來：該休息 → 下一個 00:02；其他 → 一小時後
export function nextWake(state, now = new Date()) {
  return restReason(state, now) ? nextStart(now) : now.getTime() + RETRY_GAP_MIN * 60000;
}

// 工具列圖示和 popup 的狀態：今天簽好了（ok）、上一次失敗（bad）、其他（空白）
export function badge(state, now = new Date()) {
  if (doneOn(state, now)) return { text: '✓', color: '#1e8e3e', tone: 'ok' };
  if (state.last && !SUCCESS.includes(state.last)) return { text: '!', color: '#d93025', tone: 'bad' };
  return { text: '', color: null, tone: '' };
}
