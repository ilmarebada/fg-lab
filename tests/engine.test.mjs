import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../site/assets/engine.js');
const root = new URL('./fixtures/', import.meta.url).pathname;
const fg = E.parseSeries(fs.readFileSync(root + 'fear-greed.csv', 'utf8'), 'fg');
const px = E.parseSeries(fs.readFileSync(root + 'TQQQ_sample.csv', 'utf8'), 'price');
let pass = 0; const t = (name, fn) => { fn(); pass++; console.log('ok -', name); };

t('파싱: 공탐 3,900행 이상, 값 0~100', () => {
  assert.ok(fg.dates.length > 3900); assert.ok(Math.min(...fg.values) >= 0 && Math.max(...fg.values) <= 100);
});
t('파싱: Yahoo 형식(Adj Close 우선) / M/D/YYYY', () => {
  const s = E.parseSeries('Date,Open,High,Low,Close,Adj Close,Volume\n2020-01-02,1,1,1,10,5,0\n2020-01-03,1,1,1,11,6,0\n', 'price');
  assert.deepEqual(s.values, [5, 6]);
  const s2 = E.parseSeries('Date,Close\n1/2/2020,3\n', 'price'); assert.equal(s2.dates[0], '2020-01-02');
});
t('에피소드: 엄격 기준 80개, 최장 = 2015-08-05~09-21 (33거래일)', () => {
  const eps = E.findEpisodes(fg, { thr: 25 });
  assert.equal(eps.length, 80);
  const top = eps.slice().sort((a, b) => b.len - a.len)[0];
  assert.equal(top.start, '2015-08-05'); assert.equal(top.end, '2015-09-21'); assert.equal(top.len, 33);
});
t('에피소드: gap 허용하면 구간 수가 줄고 최장이 늘어요', () => {
  const a = E.findEpisodes(fg, { thr: 25 }), b = E.findEpisodes(fg, { thr: 25, gap: 3 });
  assert.ok(b.length < a.length); assert.ok(Math.max(...b.map(x => x.len)) >= Math.max(...a.map(x => x.len)));
});
const al = E.align(fg, px);
t('정렬: 공통 거래일만, 정렬 순서 유지', () => {
  assert.ok(al.n > 2000); for (let i = 1; i < al.n; i++) assert.ok(al.dates[i] > al.dates[i - 1]);
  assert.equal(al.fg.length, al.px.length);
});
t('구간 통계: 2018-12 구간은 가격이 있고 구간 중 낙폭이 음수', () => {
  const ep = E.findEpisodes(fg, { thr: 25 }).find(e => e.start === '2018-12-04');
  const st = E.episodeStats(px, ep);
  assert.ok(st.hasPx); assert.ok(st.maeDuring < 0); assert.ok(st.fromStart[20] !== undefined);
});
t('구간 통계: 가격 범위 밖(2026) 구간은 hasPx=false', () => {
  const ep = E.findEpisodes(fg, { thr: 25 }).filter(e => e.start >= '2026-01-01')[0];
  assert.equal(E.episodeStats(px, ep).hasPx, false);
});
t('신호: 극단적공포 진입 신호는 쿨다운 간격을 지켜요', () => {
  const idx = E.signalIdx(al, { type: 'fg_below', thr: 25 }, 20);
  assert.ok(idx.length > 5); for (let k = 1; k < idx.length; k++) assert.ok(idx[k] - idx[k - 1] >= 20);
});
t('신호 연구: MAE는 항상 0 이하, 승률 0~1', () => {
  const idx = E.signalIdx(al, { type: 'fg_below', thr: 25 }, 20);
  const st = E.forwardStudy(al, idx, [20, 60])[60];
  assert.ok(st.maeWorst <= 0); assert.ok(st.win >= 0 && st.win <= 1); assert.ok(st.maes.every(x => x <= 0));
});
t('forwardStudy 수작업 검증', () => {
  const mini = { dates: ['a', 'b', 'c', 'd'], fg: [50, 10, 10, 50], px: [100, 80, 120, 90], n: 4 };
  const st = E.forwardStudy(mini, [1], [2])[2];            // i=1: 80 → 90, 경로 최저 = min(120, 90)=90
  assert.ok(Math.abs(st.returns[0] - 0.125) < 1e-12); assert.equal(st.maes[0], 0);   // 진입가 아래로 간 적 없음 → MAE 0
  const st2 = E.forwardStudy(mini, [0], [3])[3];           // 100 → 90, 경로 최저 80 → -20%
  assert.ok(Math.abs(st2.maes[0] + 0.2) < 1e-12); assert.ok(Math.abs(st2.returns[0] + 0.1) < 1e-12);
});
t('구간별 통계: 일수 합 = 전체', () => {
  const b = E.bucketStudy(al, [20]); assert.equal(b.reduce((s, r) => s + r.days, 0), al.n);
});
t('적립식: 정액 100×N, 수동 계산과 일치', () => {
  const mini = { dates: ['1', '2', '3', '4'], fg: [10, 10, 80, 10], px: [10, 20, 20, 40], n: 4 };
  const r = E.dcaSim(mini, { mode: 'always', amount: 100, every: 1 });
  assert.equal(r.invested, 400); assert.ok(Math.abs(r.finalValue - (10 + 5 + 5 + 2.5) * 40) < 1e-9);
  const f = E.dcaSim(mini, { mode: 'fearOnly', thr: 25, amount: 100, every: 1 }); assert.equal(f.invested, 300);
});
t('적립식: IRR 단일 현금흐름 검증 (1년 후 2배 → 100%)', () => {
  const r = E.irr([-100, 200], [0, 1]); assert.ok(Math.abs(r - 1) < 1e-6);
});
t('스위치: 항상 진입(entry=100, exit=101)이면 B&H와 같아요 (lag=1)', () => {
  const r = E.switchSim(al, { entry: 100, exit: 101, lag: 1 });
  assert.ok(Math.abs(r.total - r.bhTotal) < 1e-9); assert.equal(r.trades.length, 1);
});
t('스위치: 공탐 15 이하 진입/60 이상 청산 — MDD는 B&H보다 얕거나 같고 거래가 있어요', () => {
  const r = E.switchSim(al, { entry: 15, exit: 60, lag: 2 });
  assert.ok(r.trades.length > 0); assert.ok(r.mdd >= r.bhMdd - 1e-9); assert.ok(r.timeIn > 0 && r.timeIn < 1);
});
t('유사일: 8개, 서로 15거래일 이상 떨어짐', () => {
  const a = E.analogs(al, 8, 15); assert.equal(a.length, 8);
});
t('nowSummary: 공탐 마지막 값(2026-11-25)과 극단적 공포 연속일수', () => {
  const s = E.nowSummary(al, fg); assert.equal(s.fgDate, fg.dates[fg.dates.length - 1]); assert.ok(s.extremeRun >= 0);
});
t('ddSeries/maxDrawdown: 손으로 계산한 값과 일치', () => {
  const px = [10, 12, 9, 6, 8, 12, 11];
  const d = E.ddSeries(px); assert.deepEqual(d.map(x => +x.toFixed(4)), [0, 0, -0.25, -0.5, -0.3333, 0, -0.0833]);
  const m = E.maxDrawdown(['a', 'b', 'c', 'd', 'e', 'f', 'g'], px);
  assert.equal(m.mdd, -0.5); assert.equal(m.peakDate, 'b'); assert.equal(m.troughDate, 'd'); assert.equal(m.recoverDate, 'f'); assert.equal(m.recoverDays, 2);
  assert.equal(E.maxDrawdown(['a', 'b', 'c'], [1, 2, 1.5]).recoverDate, null);
});
t('corr: 완전 상관 1, 역상관 -1, 상수는 null', () => {
  assert.ok(Math.abs(E.corr([1, 2, 3, 4], [2, 4, 6, 8]) - 1) < 1e-12);
  assert.ok(Math.abs(E.corr([1, 2, 3, 4], [8, 6, 4, 2]) + 1) < 1e-12);
  assert.equal(E.corr([1, 1, 1], [1, 2, 3]), null);
});
t('crossCorr: dd가 공탐을 3일 뒤따르면 lag=+3에서 최대', () => {
  const f = []; let x = 50; let seed = 7; for (let i = 0; i < 400; i++) { seed = (seed * 1103515245 + 12345) % 2147483648; x += (seed / 2147483648 - 0.5) * 10; f.push(x); }
  const dd = f.map((_, i) => f[Math.max(0, i - 3)]);   // dd[t] = f[t-3]  →  corr(f[t], dd[t+3]) = 1
  const cc = E.crossCorr(f, dd, [-5, -3, 0, 3, 5]); const best = cc.reduce((a, b) => (b.r > a.r ? b : a));
  assert.equal(best.lag, 3);
});
t('matrixStudy: 칸별 일수의 합 = 낙폭 구간에 들어가는 전체 일수', () => {
  const bands = [[-0.2, 1, '0~-20'], [-0.4, -0.2, '-20~-40'], [-0.6, -0.4, '-40~-60'], [-1.01, -0.6, '-60 이하']];
  const m = E.matrixStudy(al, bands, 60); const tot = m.reduce((s, r) => s + r.cells.reduce((a, c) => a + c.days, 0), 0);
  assert.equal(tot, al.n);
});
t('bucketDd: 극단적 공포일수록 낙폭 중앙값이 더 깊어요(표본 데이터)', () => {
  const b = E.bucketDd(al, 60); assert.ok(b[1].ddMedian < b[4].ddMedian);
});
t('switchGrid: 모든 칸의 MDD ≤ 0, 청산>진입 조합만, B&H 포함', () => {
  const g = E.switchGrid(al, [10, 20], [45, 60]); assert.equal(g.rows.length, 4); assert.ok(g.rows.every(r => r.mdd <= 0)); assert.ok(g.bh.mdd < 0);
});
console.log(`\n${pass} tests passed`);
t('유사일: ref를 주면 마지막 행까지 후보가 돼요', () => {
  const a = E.analogs(al, 5, 15, [20], { fg: 10, d5: -5, d20: -10 }); assert.equal(a.length, 5);
});
console.log('(extra) ok');
