// 注入蝦幣頁執行的程式（一般 script，不能用 import/export）。
// 背景程式先注入這個檔，再呼叫 globalThis.coinCheckin.start()；兩次注入在同一個隔離環境，看得到彼此。
// 測試會 import 這個檔，測 judge 和 choose。
//
// 2026-12-11 實際看過的頁面：簽到是一個 <button>，已簽時寫「明天再回來簽到，可獲得 0.5 蝦幣！」；
// 旁邊「連續簽到七天最多可抽到 100.00 蝦幣！」是一般文字，不是按鈕，所以只看按鈕。
// 網站切成英文時這一區還是中文，英文只是備用。
(() => {
  const SAYS_DONE = ['明天', '明日', '已簽到', '已領取', 'tomorrow', 'checked in', 'already'];
  const SAYS_READY = ['簽到', '領取', 'check in', 'check-in', 'claim'];
  const LONGEST = 50;
  const RANK = { out: 0, ready: 1, done: 2 };

  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const mentions = (text, words) => words.some((w) => text.includes(w));

  // 一個按鈕的文字代表什麼：'out' 要先登入、'done' 今天簽過、'ready' 可以簽、null 不相關
  function judge(raw) {
    const text = clean(raw).toLowerCase();
    if (!text || text.length > LONGEST) return null;
    if (!text.includes('蝦幣') && !/\bcoins?\b/.test(text)) return null;
    if (text.replace(/ /g, '').includes('登入以') || /^log ?in to\b/.test(text)) return 'out';
    if (mentions(text, SAYS_DONE)) return 'done';
    if (mentions(text, SAYS_READY)) return 'ready';
    return null;
  }

  // items: [{ text, leavesPage }]。回傳 { verdict, item } 或 null。
  // 要登入的最優先。再來是能簽的：誤判成已簽會整天不簽（斷簽），誤判成能簽只是多按一下。
  // 會連到別頁的（例如下方「簽到領蝦幣」遊戲圖示）不是簽到按鈕。同一種挑字最少的，通常是最裡層那個。
  function choose(items) {
    let best = null;
    for (const item of items) {
      const verdict = judge(item.text);
      if (!verdict || (item.leavesPage && verdict !== 'out')) continue;
      const shorter = best && verdict === best.verdict && clean(item.text).length < clean(best.item.text).length;
      if (!best || RANK[verdict] < RANK[best.verdict] || shorter) best = { verdict, item };
    }
    return best;
  }

  // 連結 href 會不會離開目前這頁 here。看不懂的網址當成會離開（不把它當簽到按鈕，也不會讓整個流程出錯）
  function goesElsewhere(href, here) {
    let to;
    try {
      to = new URL(href, here);
    } catch {
      return true;
    }
    if (to.protocol === 'javascript:') return false;
    const from = new URL(here);
    return to.origin + to.pathname !== from.origin + from.pathname;
  }

  // ---------- 以下要在真的頁面上才能跑 ----------

  function leavesPage(el) {
    const a = el.closest('a[href]');
    return !!a && goesElsewhere(a.getAttribute('href'), location.href);
  }

  function scan() {
    // 先用不需要排版的 textContent 篩掉沒提到蝦幣的按鈕，再對剩下的做較貴的檢查
    const items = [...document.querySelectorAll('button, [role="button"]')]
      .filter((el) => /蝦幣|coin/i.test(el.textContent) && el.checkVisibility())
      .map((el) => ({ el, text: el.innerText, leavesPage: leavesPage(el) }));
    return choose(items);
  }

  // 每 0.5 秒看一次，直到 test() 有結果或時間到（時間到回傳 null）
  async function waitFor(test, ms) {
    const end = Date.now() + ms;
    for (;;) {
      const got = test();
      if (got || Date.now() >= end) return got || null;
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  // 頁面中途跳去登入頁或驗證頁時這段會被中斷，背景程式會再看分頁網址
  async function start() {
    const first = await waitFor(scan, 25000);
    if (!first) return { status: 'notfound', detail: '' };
    const detail = clean(first.item.text);
    if (first.verdict === 'out') return { status: 'login', detail };
    if (first.verdict === 'done') return { status: 'already', detail };

    first.item.el.click();
    const after = await waitFor(() => {
      const now = scan();
      return now?.verdict === 'done' ? now : null;
    }, 8000);
    return after ? { status: 'done', detail: clean(after.item.text) } : { status: 'clicked', detail };
  }

  globalThis.coinCheckin = { judge, choose, goesElsewhere, start };
})();
