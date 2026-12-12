import { COINS_PAGE, WAKE_ALARM, CHECKIN_NOW, KEYS, MESSAGES, badge, stampOf } from './logic.js';

const $ = (id) => document.getElementById(id);
const shortTime = (stamp) => stamp.slice(5, 16); // MM-DD HH:MM
const STATUS_TEXT = { ok: '今天已簽到', bad: '上一次沒成功', '': '今天還沒簽到' };

function row({ at, status, detail }) {
  const li = document.createElement('li');
  const time = document.createElement('time');
  time.textContent = shortTime(at);
  const msg = document.createElement('span');
  msg.textContent = MESSAGES[status] ?? status;
  li.append(time, msg);
  if (detail) {
    const more = document.createElement('span');
    more.className = 'detail';
    more.textContent = detail;
    li.append(more);
  }
  return li;
}

async function show() {
  const [state, alarm] = await Promise.all([chrome.storage.local.get(KEYS), chrome.alarms.get(WAKE_ALARM)]);
  const { tone } = badge(state);
  const status = $('status');
  status.dataset.tone = tone;
  status.textContent = STATUS_TEXT[tone];

  $('next').textContent = alarm ? `下次自動檢查：${shortTime(stampOf(new Date(alarm.scheduledTime)))}` : '';

  const history = state.history || [];
  $('history').replaceChildren(...history.map(row));
  $('empty').hidden = history.length > 0;
}

$('now').addEventListener('click', async (ev) => {
  const btn = ev.currentTarget;
  const idle = btn.textContent;
  btn.disabled = true;
  btn.textContent = '簽到中…';
  try {
    await chrome.runtime.sendMessage({ type: CHECKIN_NOW });
  } finally {
    btn.disabled = false;
    btn.textContent = idle;
  }
});

$('page').addEventListener('click', () => {
  chrome.tabs.create({ url: COINS_PAGE });
  window.close();
});

// 背景程式寫入新結果時（自動或手動）自動更新畫面
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') show();
});

show();
