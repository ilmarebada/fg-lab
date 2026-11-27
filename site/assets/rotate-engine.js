/* 2배 ↔ 3배 로테이션 백테스트 엔진 (순수 함수, 브라우저·node 공용) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RotEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TD = 252;

  /** 두 가격 시리즈({dates, values})의 공통 거래일만 남겨요 */
  function alignPair(a, b) {
    const m = new Map(); b.dates.forEach((d, i) => m.set(d, b.values[i]));
    const dates = [], p2 = [], p3 = [];
    a.dates.forEach((d, i) => { if (m.has(d) && a.values[i] > 0 && m.get(d) > 0) { dates.push(d); p2.push(a.values[i]); p3.push(m.get(d)); } });
    return { dates, p2, p3, n: dates.length };
  }
  function idxGE(dates, d) { let lo = 0, hi = dates.length; while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] < d) lo = m + 1; else hi = m; } return lo; }
  function idxLE(dates, d) { return idxGE(dates, d + '￿') - 1; }
  function mddOf(v) { let pk = -Infinity, m = 0; for (const x of v) { if (x > pk) pk = x; const d = x / pk - 1; if (d < m) m = d; } return m; }
  function cagrOf(v0, v1, days) { return days > 0 && v0 > 0 ? Math.pow(v1 / v0, TD / days) - 1 : null; }

  /**
   * 하락일(기준 종목 일간 수익률 ≤ -thr%)마다 2배를 팔아 3배를 사요. 체결은 그날 종가.
   * o = { start, end, init2, init3, ref:'3x'|'2x', thr(%, 0이면 0% 미만 모든 하락일),
   *       mode:'fixed'|'pct'|'prop', amount(원), pct(2배 보유분의 %), prop(하락 1%당 원),
   *       fee(편도 %), reverse:{on, thr(%), mode, amount, pct, prop} 상승일에 3배→2배 되돌리기 }
   */
  function rotationSim(d, o) {
    o = Object.assign({ init2: 1e7, init3: 1e7, ref: '3x', thr: 0, mode: 'fixed', amount: 5e5, pct: 5, prop: 5e5, fee: 0, reverse: null }, o || {});
    const s = Math.max(0, o.start ? idxGE(d.dates, o.start) : 0);
    const e = Math.min(d.n - 1, o.end ? idxLE(d.dates, o.end) : d.n - 1);
    if (e - s < 2) return null;
    const f = 1 - (o.fee || 0) / 100;
    let sh2 = o.init2 / d.p2[s], sh3 = o.init3 / d.p3[s];
    const curve = [], log = []; let swaps = 0, back = 0, moved = 0, movedBack = 0, exhausted = null, feesPaid = 0;
    const size = (mode, amt, pct, prop, r, holding) => mode === 'pct' ? holding * pct / 100 : mode === 'prop' ? prop * Math.abs(r) * 100 : amt;
    curve.push({ date: d.dates[s], v2: o.init2, v3: o.init3, total: o.init2 + o.init3 });
    for (let i = s + 1; i <= e; i++) {
      const p2 = d.p2[i], p3 = d.p3[i];
      const r = o.ref === '2x' ? p2 / d.p2[i - 1] - 1 : p3 / d.p3[i - 1] - 1;
      const down = o.thr > 0 ? r <= -o.thr / 100 : r < 0;
      if (down && sh2 > 1e-12) {
        const h2 = sh2 * p2; let v = Math.min(h2, size(o.mode, o.amount, o.pct, o.prop, r, h2));
        if (h2 - v < 1) v = h2;                       // 자투리는 전부
        if (v > 0) {
          sh2 -= v / p2; if (v === h2) sh2 = 0;
          const buy = v * f * f; sh3 += buy / p3; feesPaid += v - buy;
          swaps++; moved += v; log.push({ date: d.dates[i], dir: '2→3', r, amount: v });
          if (sh2 === 0 && !exhausted) exhausted = d.dates[i];
        }
      } else if (o.reverse && o.reverse.on && sh3 > 1e-12) {
        const rv = o.reverse, up = rv.thr > 0 ? r >= rv.thr / 100 : r > 0;
        if (up) {
          const h3 = sh3 * p3; let v = Math.min(h3, size(rv.mode || 'fixed', rv.amount, rv.pct, rv.prop, r, h3));
          if (h3 - v < 1) v = h3;
          if (v > 0) { sh3 -= v / p3; if (v === h3) sh3 = 0; const buy = v * f * f; sh2 += buy / p2; feesPaid += v - buy; back++; movedBack += v; log.push({ date: d.dates[i], dir: '3→2', r, amount: v }); }
        }
      }
      const v2 = sh2 * p2, v3 = sh3 * p3;
      curve.push({ date: d.dates[i], v2, v3, total: v2 + v3 });
    }
    const tot = curve.map(c => c.total), init = o.init2 + o.init3, last = curve[curve.length - 1];
    return {
      start: d.dates[s], end: d.dates[e], days: e - s, init, final: last.total, total: last.total / init - 1,
      cagr: cagrOf(init, last.total, e - s), mdd: mddOf(tot), swaps, back, moved, movedBack, feesPaid, exhausted,
      w3: last.total > 0 ? last.v3 / last.total : null, curve, log
    };
  }

  /** 비교용: 그냥 둘 다 보유 / 2배 올인 / 3배 올인 (같은 기간, 같은 총액) */
  function baselines(d, o) {
    const init2 = o.init2 == null ? 1e7 : o.init2, init3 = o.init3 == null ? 1e7 : o.init3, T = init2 + init3;
    const mk = (a2, a3) => rotationSim(d, Object.assign({}, o, { init2: a2, init3: a3, thr: 1e9, reverse: null, fee: 0 }));
    return { hold: mk(init2, init3), all2: mk(T, 0), all3: mk(0, T) };
  }

  /** 시작일을 매달 바꿔 가며 years년씩 돌려서 "그냥 둘 다 보유"와 비교해요 */
  function rollingTest(d, o, years) {
    const H = Math.round(years * TD), out = []; let lastMonth = '';
    for (let i = 0; i + H < d.n; i++) {
      const m = d.dates[i].slice(0, 7); if (m === lastMonth) continue; lastMonth = m;
      const oo = Object.assign({}, o, { start: d.dates[i], end: d.dates[i + H] });
      const a = rotationSim(d, oo), b = baselines(d, oo);
      if (!a || !b.hold) continue;
      out.push({ start: d.dates[i], end: d.dates[i + H], strat: a.total, hold: b.hold.total, all3: b.all3.total, all2: b.all2.total, mdd: a.mdd, holdMdd: b.hold.mdd, excess: (1 + a.total) / (1 + b.hold.total) - 1 });
    }
    const ex = out.map(x => x.excess).sort((x, y) => x - y);
    const q = p => ex.length ? ex[Math.min(ex.length - 1, Math.floor(p * (ex.length - 1)))] : null;
    return {
      rows: out, n: out.length, winVsHold: out.length ? out.filter(x => x.excess > 0).length / out.length : null,
      winVsAll3: out.length ? out.filter(x => x.strat > x.all3).length / out.length : null,
      median: q(0.5), p10: q(0.1), p90: q(0.9), worst: ex[0], best: ex[ex.length - 1],
      mddBetter: out.length ? out.filter(x => x.mdd > x.holdMdd).length / out.length : null
    };
  }

  return { alignPair, rotationSim, baselines, rollingTest, mddOf, cagrOf, idxGE, idxLE };
});
