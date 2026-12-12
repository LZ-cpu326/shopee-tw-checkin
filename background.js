// 蝦皮每日簽到：背景程式（MV3 service worker）。
//
// 只用一個鬧鐘，每次醒來都重新算下一次（logic.js 的 nextWake）：
//   今天簽好了、或這輪試滿 RETRY_LIMIT 次 → 下一個 00:02
//   還沒簽好 → 一小時後再試
// 鬧鐘本身也設成每小時重複：跑到一半 service worker 被關掉、沒來得及重排，一小時後還是會再醒來。
// Chrome 啟動、或電腦睡醒補響遲到的鬧鐘時，都改成 1 分鐘後再試（等視窗和網路就緒）。
// 每次開 Chrome 重新計次靠 storage.session 自動清空（見 logic.js 開頭），不用在啟動時寫入。
// 蝦皮登出或要求驗證時不自己處理，只在工具列亮紅色「!」。

import {
  COINS_PAGE, WAKE_ALARM, CHECKIN_NOW, KEYS, RETRY_GAP_MIN, decide, afterRun, nextWake, pageProblem, badge
} from './logic.js';

const LOAD_LIMIT_MS = 30000;
const LATE_MS = 5 * 60000; // 鬧鐘晚了這麼多才響，表示 Chrome 剛開或電腦剛睡醒

const load = async () => {
  const [kept, session] = await Promise.all([chrome.storage.local.get(KEYS), chrome.storage.session.get('round')]);
  return { ...kept, ...session };
};
const wakeAt = (when) => chrome.alarms.create(WAKE_ALARM, { when, periodInMinutes: RETRY_GAP_MIN });
const errText = (e) => String(e?.message ?? e);

// 1 分鐘後試第一次（等視窗和網路就緒）
async function boot() {
  await wakeAt(Date.now() + 60000);
  await paintBadge(await load());
}

// 安裝或更新：清掉舊版留下的鬧鐘和 storage 欄位
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.alarms.clearAll();
  const stale = Object.keys(await chrome.storage.local.get(null)).filter((k) => !KEYS.includes(k));
  await chrome.storage.local.remove(stale);
  await boot();
});

chrome.runtime.onStartup.addListener(boot);

// 遲到的鬧鐘不馬上跑，跟啟動一樣排到 1 分鐘後；兩邊排的時間相同，誰先誰後都沒關係
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== WAKE_ALARM) return;
  if (Date.now() - alarm.scheduledTime > LATE_MS) boot();
  else attempt(false);
});

// 只接受自己的 popup
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab || msg?.type !== CHECKIN_NOW) return;
  attempt(true).then(() => reply({ ok: true }));
  return true;
});

// 同一時間只跑一次。service worker 被關掉時這個變數會跟著消失，跑到一半的那次也停了。
let running = null;

function attempt(manual) {
  running ??= go(manual).finally(() => {
    running = null;
  });
  return running;
}

async function go(manual) {
  let state = await load();
  const plan = decide(state, { manual });
  let patch = {};
  if (plan.go) {
    await chrome.storage.session.set(plan.patch);
    state = { ...state, ...plan.patch };
    patch = afterRun(state, await visit(), { day: plan.day });
    state = { ...state, ...patch };
  }
  // 先排好下一次再寫結果：popup 收到新結果時，讀到的就是新的鬧鐘時間
  await wakeAt(nextWake(state));
  await chrome.storage.local.set(patch);
  await paintBadge(state);
}

// 開一個背景分頁到蝦幣頁簽到，回傳 { status, detail }。用完就關。
async function visit() {
  let opened = null;
  try {
    opened = await openTab();
    if (!(await loaded(opened.tabId))) return { status: 'timeout', detail: '' };
    return (await problemAt(opened.tabId)) ?? (await runInPage(opened.tabId));
  } catch (e) {
    return { status: 'error', detail: errText(e) };
  } finally {
    if (opened) await closeOpened(opened);
  }
}

async function runInPage(tabId) {
  let result;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['checkin-page.js'] });
    const [frame] = await chrome.scripting.executeScript({ target: { tabId }, func: () => globalThis.coinCheckin.start() });
    result = frame?.result ?? { status: 'error', detail: '頁面沒有回傳結果' };
  } catch (e) {
    result = { status: 'error', detail: errText(e) };
  }
  // 頁面中途跳去登入頁或驗證頁時，注入的程式會中斷或看錯：以分頁最後的網址為準
  return (await problemAt(tabId)) ?? result;
}

// 分頁停在登入頁或驗證頁時回傳對應結果，否則 null
async function problemAt(tabId) {
  try {
    const kind = pageProblem((await chrome.tabs.get(tabId)).url);
    return kind ? { status: kind, detail: '' } : null;
  } catch {
    return null;
  }
}

// 有 Chrome 視窗就開背景分頁；一個都沒有（例如 Chrome 正在啟動）就開一個最小化的視窗
async function openTab() {
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  if (windows.length) {
    const tab = await chrome.tabs.create({ url: COINS_PAGE, active: false });
    return { tabId: tab.id, windowId: null };
  }
  const win = await chrome.windows.create({ url: COINS_PAGE, state: 'minimized', focused: false });
  return { tabId: win.tabs[0].id, windowId: win.id };
}

// 只關自己開的：自己開的視窗裡如果使用者又開了別的分頁，就只關簽到分頁
async function closeOpened({ tabId, windowId }) {
  try {
    if (windowId !== null && (await chrome.tabs.query({ windowId })).length <= 1) {
      await chrome.windows.remove(windowId);
    } else {
      await chrome.tabs.remove(tabId);
    }
  } catch {
    // 使用者已經自己關掉了
  }
}

// 等分頁載入完成（已經完成就馬上回傳 true），逾時回傳 false
function loaded(tabId) {
  return new Promise((resolve) => {
    const finish = (ok) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdate);
      resolve(ok);
    };
    const onUpdate = (id, change) => {
      if (id === tabId && change.status === 'complete') finish(true);
    };
    const timer = setTimeout(() => finish(false), LOAD_LIMIT_MS);
    chrome.tabs.onUpdated.addListener(onUpdate);
    chrome.tabs.get(tabId).then(
      // 剛開的分頁可能還停在空白頁、狀態已經是 complete，要確定已經到了蝦皮才算
      (tab) => { if (tab.status === 'complete' && tab.url?.startsWith('https://shopee.tw/')) finish(true); },
      () => finish(false)
    );
  });
}

async function paintBadge(state) {
  const { text, color } = badge(state);
  await chrome.action.setBadgeText({ text });
  if (color) await chrome.action.setBadgeBackgroundColor({ color });
}
