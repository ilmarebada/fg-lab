import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../site/assets/rotate-engine.js');
let pass = 0; const t = (n, f) => { f(); pass++; console.log('ok -', n); };
// 3일: 3배가 2일째 -10% 하락, 3일째 +10%
const d = R.alignPair({ dates: ['a', 'b', 'c'], values: [100, 95, 100] }, { dates: ['a', 'b', 'c'], values: [10, 9, 9.9] });
t('정렬', () => assert.equal(d.n, 3));
t('하락일에 고정금액 2→3 이동, 손계산 일치', () => {
  const r = R.rotationSim(d, { init2: 1000, init3: 1000, amount: 190, fee: 0 });
  // b: v2=950 → 190 매도, sh2=10-2=8, sh3=100+190/9=121.111 ; c: v2=800, v3=121.111*9.9=1199
  assert.equal(r.swaps, 1); assert.ok(Math.abs(r.final - (800 + (100 + 190 / 9) * 9.9)) < 1e-9);
});
t('보유분보다 큰 금액이면 전부 이동하고 소진일 기록', () => {
  const r = R.rotationSim(d, { init2: 1000, init3: 1000, amount: 1e9 });
  assert.equal(r.exhausted, 'b'); assert.equal(r.curve[2].v2, 0);
});
t('수수료: 이동액에 양방향 적용', () => {
  const r = R.rotationSim(d, { init2: 1000, init3: 1000, amount: 190, fee: 1 });
  assert.ok(Math.abs(r.feesPaid - 190 * (1 - 0.99 * 0.99)) < 1e-9);
});
t('임계값: -15% 이하만이면 거래 없음 = 그냥 보유', () => {
  const r = R.rotationSim(d, { init2: 1000, init3: 1000, thr: 15 }), b = R.baselines(d, { init2: 1000, init3: 1000 });
  assert.equal(r.swaps, 0); assert.ok(Math.abs(r.final - b.hold.final) < 1e-9);
});
t('역방향: 상승일에 3→2', () => {
  const r = R.rotationSim(d, { init2: 1000, init3: 1000, amount: 100, reverse: { on: true, mode: 'fixed', amount: 50 } });
  assert.equal(r.back, 1); assert.equal(r.log[1].dir, '3→2');
});
t('MDD', () => assert.equal(R.mddOf([1, 2, 1, 3]), -0.5));
t('롤링: 행마다 시작월이 달라요', () => {
  const ds = [], a = [], b = []; for (let i = 0; i < 800; i++) { const dt = new Date(Date.UTC(2010, 0, 1) + i * 864e5 * 1.45); ds.push(dt.toISOString().slice(0, 10)); a.push(100 + Math.sin(i / 9) * 10 + i * .05); b.push(50 + Math.sin(i / 9) * 15 + i * .06); }
  const p = R.alignPair({ dates: ds, values: a }, { dates: ds, values: b }); const rt = R.rollingTest(p, { amount: 1e5 }, 1);
  assert.ok(rt.n > 5); assert.equal(new Set(rt.rows.map(x => x.start.slice(0, 7))).size, rt.n);
});
console.log(`\n${pass} tests passed`);
