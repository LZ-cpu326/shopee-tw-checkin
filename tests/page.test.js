import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../checkin-page.js';

const { judge, choose, goesElsewhere } = globalThis.coinCheckin;
const btn = (text, leavesPage = false) => ({ text, leavesPage });

// 2026-12-11 實際頁面（已簽狀態）上的簽到按鈕
const REAL_DONE = '明天再回來簽到，可獲得 0.5 蝦幣！';

test('真實頁面：已簽的按鈕判斷成 done', () => {
  assert.equal(judge(REAL_DONE), 'done');
  const pick = choose([btn(REAL_DONE), btn('兌換'), btn('兌換')]);
  assert.equal(pick.verdict, 'done');
  assert.equal(pick.item.text, REAL_DONE);
});

test('還沒簽的按鈕判斷成 ready', () => {
  assert.equal(judge('今日簽到 獲得 0.5 蝦幣'), 'ready');
  assert.equal(judge('領取 0.5 蝦幣'), 'ready');
});

test('「明天再回來領取」是已簽，不是能簽', () => {
  assert.equal(judge('明天再回來領取 0.5 蝦幣'), 'done');
});

test('能簽的優先於已簽（誤判成已簽會斷簽）', () => {
  assert.equal(choose([btn(REAL_DONE), btn('簽到領 1 蝦幣')]).verdict, 'ready');
});

test('要登入的最優先，連結裡的也算', () => {
  assert.equal(judge('登入以獲得蝦幣'), 'out');
  assert.equal(judge('登入 以 領取 蝦幣'), 'out');
  assert.equal(judge('Log in to get coins'), 'out');
  assert.equal(choose([btn('簽到領 1 蝦幣'), btn('登入以獲得蝦幣', true)]).verdict, 'out');
});

test('連到別頁、太長、沒提到蝦幣、不相關的都不算', () => {
  assert.equal(choose([btn('簽到領蝦幣', true)]), null);
  assert.equal(judge('簽到'.repeat(30) + '蝦幣'), null);
  assert.equal(judge('立即簽到'), null);
  assert.equal(judge('兌換 100 蝦幣'), null);
  assert.equal(judge(''), null);
  assert.equal(judge(undefined), null);
});

test('多餘空白會被整理，同一種挑字最少的', () => {
  assert.equal(judge('  明天再回來\n簽到  蝦幣 '), 'done');
  const pick = choose([btn('每日簽到 0.5 蝦幣 連續七天'), btn('簽到 0.5 蝦幣')]);
  assert.equal(pick.item.text, '簽到 0.5 蝦幣');
});

test('英文備用', () => {
  assert.equal(judge('Check in to get 0.5 coins'), 'ready');
  assert.equal(judge('Come back tomorrow for 0.5 coins'), 'done');
  assert.equal(judge('Already checked in · 0.5 coins'), 'done');
});

test('goesElsewhere：同一頁的錨點不算離開，別頁、壞掉的網址算離開', () => {
  const here = 'https://shopee.tw/shopee-coins';
  assert.equal(goesElsewhere('#', here), false);
  assert.equal(goesElsewhere('#top', here), false);
  assert.equal(goesElsewhere('javascript:void(0)', here), false);
  assert.equal(goesElsewhere('/shopee-coins?x=1', here), false);
  assert.equal(goesElsewhere('/game/checkin', here), true);
  assert.equal(goesElsewhere('https://other.example/shopee-coins', here), true);
  assert.equal(goesElsewhere('http://', here), true);
  assert.equal(goesElsewhere('https://[x', here), true);
});
