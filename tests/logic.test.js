import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RETRY_LIMIT, RETRY_GAP_MIN, HISTORY_SIZE, dayOf, stampOf, tooEarly, doneOn, nextStart,
  pageProblem, decide, afterRun, nextWake, badge
} from '../logic.js';

const at = (s) => new Date(s); // 本地時間
const TODAY = '2026-12-11';
const noon = at('2026-12-11T12:00:00');
const ms = (s) => at(s).getTime();

test('dayOf／stampOf 用本地時間', () => {
  assert.equal(dayOf(at('2026-12-11T00:00:01')), '2026-12-11');
  assert.equal(dayOf(at('2026-12-10T23:59:59')), '2026-12-10');
  assert.equal(dayOf(at('2026-01-05T08:00:00')), '2026-01-05');
  assert.equal(stampOf(at('2026-01-05T08:04:09')), '2026-01-05 08:04:09');
});

test('00:00–00:01 算太早', () => {
  assert.equal(tooEarly(at('2026-12-11T00:00:00')), true);
  assert.equal(tooEarly(at('2026-12-11T00:01:59')), true);
  assert.equal(tooEarly(at('2026-12-11T00:02:00')), false);
  assert.equal(tooEarly(at('2026-12-10T23:59:59')), false);
});

test('nextStart 是下一個 00:02（跨月也對）', () => {
  assert.equal(nextStart(at('2026-12-11T00:01:00')), ms('2026-12-11T00:02:00'));
  assert.equal(nextStart(at('2026-12-11T00:02:00')), ms('2026-12-12T00:02:00'));
  assert.equal(nextStart(noon), ms('2026-12-12T00:02:00'));
  assert.equal(nextStart(at('2026-12-31T23:00:00')), ms('2027-01-01T00:02:00'));
});

test('pageProblem 認得登入頁和驗證頁', () => {
  assert.equal(pageProblem('https://shopee.tw/buyer/login?next=x'), 'login');
  assert.equal(pageProblem('https://shopee.tw/verify/traffic/error?is_logged_in=false'), 'login');
  assert.equal(pageProblem('https://shopee.tw/verify/traffic/error?is_logged_in=true'), 'verify');
  assert.equal(pageProblem('https://shopee.tw/verify/ivs?x=1'), 'verify');
  assert.equal(pageProblem('https://shopee.tw/shopee-coins'), null);
  assert.equal(pageProblem('https://shopee.tw/shopee-coins?from=verify/'), null);
  assert.equal(pageProblem(undefined), null);
  assert.equal(pageProblem(''), null);
});

test('decide：今天簽好了、太早、次數用完就不跑', () => {
  assert.deepEqual(decide({ checkedOn: TODAY }, { now: noon }), { go: false, why: 'done' });
  assert.deepEqual(decide({}, { now: at('2026-12-11T00:01:00') }), { go: false, why: 'early' });
  assert.deepEqual(decide({ round: { day: TODAY, count: RETRY_LIMIT } }, { now: noon }), { go: false, why: 'limit' });
});

test('decide：要跑時次數加一，昨天的次數不算', () => {
  assert.deepEqual(decide({ round: { day: TODAY, count: 1 } }, { now: noon }),
    { go: true, day: TODAY, patch: { round: { day: TODAY, count: 2 } } });
  assert.deepEqual(decide({ checkedOn: '2026-12-10', round: { day: '2026-12-10', count: 3 } }, { now: noon }),
    { go: true, day: TODAY, patch: { round: { day: TODAY, count: 1 } } });
});

test('decide：手動不受限制，也不消耗自動次數', () => {
  const full = { checkedOn: TODAY, round: { day: TODAY, count: RETRY_LIMIT } };
  assert.deepEqual(decide(full, { manual: true, now: noon }), { go: true, day: TODAY, patch: {} });
  assert.deepEqual(decide({}, { manual: true, now: at('2026-12-11T00:00:30') }), { go: true, day: TODAY, patch: {} });
});

test('afterRun：成功記下今天，失敗不記', () => {
  for (const status of ['done', 'already']) {
    assert.equal(afterRun({}, { status }, { day: TODAY, now: noon }).checkedOn, TODAY);
  }
  for (const status of ['clicked', 'login', 'verify', 'notfound', 'timeout', 'error']) {
    const p = afterRun({}, { status }, { day: TODAY, now: noon });
    assert.equal('checkedOn' in p, false, status);
    assert.equal(p.last, status);
  }
});

test('afterRun：23:59 出發、過午夜才讀到的「已簽」不算今天', () => {
  const p = afterRun({}, { status: 'already' }, { day: '2026-12-10', now: at('2026-12-11T00:00:20') });
  assert.equal('checkedOn' in p, false);
});

test('afterRun：00:00–00:01 的手動結果不算', () => {
  const p = afterRun({}, { status: 'already' }, { day: TODAY, now: at('2026-12-11T00:01:00') });
  assert.equal('checkedOn' in p, false);
});

test('afterRun：紀錄新的在前，最多 HISTORY_SIZE 筆', () => {
  const old = Array.from({ length: HISTORY_SIZE }, (_, i) => ({ at: 'x', status: 'error', detail: String(i) }));
  const p = afterRun({ history: old }, { status: 'done', detail: '好了' }, { day: TODAY, now: noon });
  assert.equal(p.history.length, HISTORY_SIZE);
  assert.deepEqual(p.history[0], { at: '2026-12-11 12:00:00', status: 'done', detail: '好了' });
  assert.equal(p.history[1].detail, '0');
});

test('nextWake：簽好了、次數滿了、太早 → 下一個 00:02；其他 → 一小時後', () => {
  assert.equal(nextWake({ checkedOn: TODAY }, noon), ms('2026-12-12T00:02:00'));
  assert.equal(nextWake({ round: { day: TODAY, count: RETRY_LIMIT } }, noon), ms('2026-12-12T00:02:00'));
  assert.equal(nextWake({}, at('2026-12-11T00:00:30')), ms('2026-12-11T00:02:00'));
  assert.equal(nextWake({ round: { day: TODAY, count: 1 } }, noon), noon.getTime() + RETRY_GAP_MIN * 60000);
  assert.equal(nextWake({ checkedOn: '2026-12-10' }, noon), noon.getTime() + RETRY_GAP_MIN * 60000);
});

test('badge／doneOn', () => {
  assert.equal(doneOn({ checkedOn: TODAY }, noon), true);
  assert.equal(badge({ checkedOn: TODAY, last: 'error' }, noon).tone, 'ok');
  assert.equal(badge({ last: 'notfound' }, noon).tone, 'bad');
  assert.equal(badge({ last: 'already', checkedOn: '2026-12-10' }, noon).tone, '');
  assert.deepEqual(badge({}, noon), { text: '', color: null, tone: '' });
});
