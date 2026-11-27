/* 공탐(Fear & Greed) × 레버리지 ETF 분석 엔진
 * 순수 함수만 모아 둔 파일이라 브라우저(window.FGEngine)와 node(require) 양쪽에서 쓸 수 있어요.
 * 모든 수익률은 "종가 → 종가" 기준이고, 가격은 분할·배당 조정 종가를 가정해요.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FGEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TRADING_DAYS = 252;

  /* ---------- 파싱 ---------- */
  function splitCSVLine(line) {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === ',' && !q) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }

  function normDate(s) {
    s = String(s).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);          // M/D/YYYY (미국식)
    if (m) return m[3] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0');
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);                  // YYYYMMDD
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return null;
  }

  /** CSV → {dates, values}. kind: 'price' | 'fg'.
   *  price: Adj Close 열이 있으면 우선 사용, 없으면 Close.  fg: 'Fear Greed' / 'value' / 'score' 열. */
  function parseSeries(text, kind) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim().length);
    if (lines.length < 2) return { dates: [], values: [] };
    const head = splitCSVLine(lines[0]).map(h => h.trim().toLowerCase().replace(/[\s_]+/g, ''));
    const di = head.findIndex(h => h === 'date' || h === 'datetime' || h === 'time');
    let vi = -1;
    if (kind === 'price') {
      vi = head.findIndex(h => h === 'adjclose');
      if (vi < 0) vi = head.findIndex(h => h === 'close' || h === 'price');
    } else {
      vi = head.findIndex(h => h === 'feargreed' || h === 'value' || h === 'score' || h === 'fng');
    }
    if (di < 0 || vi < 0) throw new Error('CSV 헤더에서 날짜/값 열을 찾지 못했어요: ' + lines[0].slice(0, 80));
    const map = new Map();
    for (let k = 1; k < lines.length; k++) {
      const c = splitCSVLine(lines[k]);
      const d = normDate(c[di]); const v = parseFloat(String(c[vi]).replace(/,/g, ''));
      if (d && isFinite(v) && (kind !== 'price' || v > 0)) map.set(d, v);
    }
    const dates = Array.from(map.keys()).sort();
    return { dates, values: dates.map(d => map.get(d)) };
  }

  /** 가격 거래일 기준으로 공탐을 맞춰요 (둘 다 있는 날만). */
  function align(fg, px) {
    const m = new Map(); fg.dates.forEach((d, i) => m.set(d, fg.values[i]));
    const dates = [], f = [], p = [];
    px.dates.forEach((d, i) => { if (m.has(d)) { dates.push(d); f.push(m.get(d)); p.push(px.values[i]); } });
    return { dates, fg: f, px: p, n: dates.length };
  }

  /* ---------- 통계 도우미 ---------- */
  function mean(a) { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; }
  function quantile(a, q) {
    if (!a.length) return null;
    const s = a.slice().sort((x, y) => x - y); const pos = (s.length - 1) * q;
    const lo = Math.floor(pos), hi = Math.ceil(pos);
    return s[lo] + (s[hi] - s[lo]) * (pos - lo);
  }
  function rollingMax(a, w) {
    const out = new Array(a.length);
    for (let i = 0; i < a.length; i++) { let m = -Infinity; for (let j = Math.max(0, i - w + 1); j <= i; j++) if (a[j] > m) m = a[j]; out[i] = m; }
    return out;
  }
  function sma(a, w) {
    const out = new Array(a.length).fill(null); let s = 0;
    for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= w) s -= a[i - w]; if (i >= w - 1) out[i] = s / w; }
    return out;
  }
  function ratingOf(v) { return v < 25 ? '극단적 공포' : v < 45 ? '공포' : v <= 55 ? '중립' : v <= 75 ? '탐욕' : '극단적 탐욕'; }

  /** 날짜 d 이하의 마지막 인덱스 (없으면 -1) */
  function idxLE(dates, d) {
    let lo = 0, hi = dates.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (dates[mid] <= d) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }
  /** 날짜 d 이상의 첫 인덱스 (없으면 -1) */
  function idxGE(dates, d) {
    let lo = 0, hi = dates.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (dates[mid] >= d) { ans = mid; hi = mid - 1; } else lo = mid + 1; }
    return ans;
  }

  /* ---------- 에피소드(극단적 공포 구간) ---------- */
  /** 공탐 시리즈만으로 구간을 찾아요. gap: 25 이상으로 잠깐 튄 날을 몇 거래일까지 같은 구간으로 볼지. */
  function findEpisodes(fg, opts) {
    const thr = opts && opts.thr != null ? opts.thr : 25;
    const minLen = (opts && opts.minLen) || 1;
    const gap = (opts && opts.gap) || 0;
    const runs = []; let s = null;
    for (let i = 0; i < fg.values.length; i++) {
      if (fg.values[i] < thr) { if (s === null) s = i; }
      else if (s !== null) { runs.push([s, i - 1]); s = null; }
    }
    if (s !== null) runs.push([s, fg.values.length - 1]);
    const merged = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] - 1 <= gap) last[1] = r[1]; else merged.push([r[0], r[1]]);
    }
    const eps = [];
    for (const [a, b] of merged) {
      let minV = Infinity, minI = a, ext = 0;
      for (let i = a; i <= b; i++) { if (fg.values[i] < thr) ext++; if (fg.values[i] < minV) { minV = fg.values[i]; minI = i; } }
      if (b - a + 1 < minLen) continue;
      eps.push({
        startIdx: a, endIdx: b, start: fg.dates[a], end: fg.dates[b], len: b - a + 1, extDays: ext,
        minFG: minV, minDate: fg.dates[minI], ongoing: b === fg.values.length - 1
      });
    }
    return eps;
  }

  /** 구간별 가격 통계. px: {dates, values}. 가격 범위 밖이면 hasPx=false. */
  function episodeStats(px, ep, horizons) {
    horizons = horizons || [20, 60, 120, 250];
    const out = Object.assign({}, ep, { hasPx: false });
    const si = idxGE(px.dates, ep.start), ei = idxLE(px.dates, ep.end);
    if (si < 0 || ei < si || px.dates[si] > ep.end) return out;
    // 가격 데이터가 구간 시작 전후로 충분히 있어야 해요 (시작일이 가격 시작보다 너무 앞이면 제외)
    if (px.dates[si] !== ep.start && idxLE(px.dates, ep.start) < 0) return out;
    out.hasPx = true; out.pxStartIdx = si; out.pxEndIdx = ei;
    const p = px.values, P0 = p[si];
    out.P0 = P0; out.retDuring = p[ei] / P0 - 1;
    let m = Infinity, mi = si;
    for (let i = si; i <= ei; i++) if (p[i] < m) { m = p[i]; mi = i; }
    out.maeDuring = m / P0 - 1;
    // 시작일에 샀다면: 이후 최대 낙폭(저점)과 그 시점 (구간 이후 최대 250거래일)
    const lim = Math.min(p.length - 1, si + 250);
    let m2 = Infinity, m2i = si;
    for (let i = si; i <= lim; i++) if (p[i] < m2) { m2 = p[i]; m2i = i; }
    out.troughRet = m2 / P0 - 1; out.troughDate = px.dates[m2i]; out.troughDays = m2i - si;
    out.fromStart = {}; out.fromEnd = {};
    for (const h of horizons) {
      out.fromStart[h] = si + h < p.length ? p[si + h] / P0 - 1 : null;
      out.fromEnd[h] = ei + h < p.length ? p[ei + h] / p[ei] - 1 : null;
    }
    out.fromTrough = {};
    for (const h of horizons) out.fromTrough[h] = m2i + h < p.length ? p[m2i + h] / m2 - 1 : null;
    // 시작가 회복까지
    out.recoverDays = null;
    for (let i = si + 1; i < p.length; i++) if (p[i] >= P0) { out.recoverDays = i - si; break; }
    const hh = rollingMax(p.slice(0, si + 1), TRADING_DAYS);
    out.ddAtStart = P0 / hh[si] - 1;
    return out;
  }

  /* ---------- 신호 규칙 ---------- */
  /** 조건 배열(cond)을 만든 뒤 "false→true"로 바뀐 날을 신호로 써요. cooldown: 신호 사이 최소 거래일. */
  function buildCond(al, rule) {
    const n = al.n, c = new Array(n).fill(false);
    const fg = al.fg, p = al.px;
    const hh = rollingMax(p, TRADING_DAYS), ma = sma(p, rule.w || 200);
    switch (rule.type) {
      case 'fg_below': for (let i = 0; i < n; i++) c[i] = fg[i] < rule.thr; break;
      case 'fg_streak': { let run = 0; for (let i = 0; i < n; i++) { run = fg[i] < rule.thr ? run + 1 : 0; c[i] = run >= rule.n; } break; }
      case 'fg_recover': {           // 공포 구간에 있다가 thr 위로 되돌아온 날 (공포 탈출 확인)
        const K = rule.lookback || 10;
        for (let i = 1; i < n; i++) {
          if (fg[i] < rule.thr) continue;
          let dip = false; for (let j = Math.max(0, i - K); j < i; j++) if (fg[j] < rule.thr) { dip = true; break; }
          c[i] = dip;
        } break;
      }
      case 'dd': for (let i = 0; i < n; i++) c[i] = p[i] / hh[i] - 1 <= -rule.pct / 100; break;
      case 'below_ma': for (let i = 0; i < n; i++) c[i] = ma[i] !== null && p[i] < ma[i]; break;
      case 'combo': for (let i = 0; i < n; i++) c[i] = fg[i] < rule.thr && p[i] / hh[i] - 1 <= -rule.pct / 100; break;
      default: throw new Error('알 수 없는 규칙: ' + rule.type);
    }
    return c;
  }

  function signalIdx(al, rule, cooldown) {
    const c = buildCond(al, rule), out = []; let last = -1e9;
    cooldown = cooldown == null ? 20 : cooldown;
    for (let i = 1; i < al.n; i++) {
      if (c[i] && !c[i - 1] && i - last >= cooldown) { out.push(i); last = i; }
    }
    return out;
  }

  function summarize(arr) {
    if (!arr.length) return null;
    return {
      n: arr.length, win: arr.filter(x => x > 0).length / arr.length, mean: mean(arr),
      median: quantile(arr, .5), p10: quantile(arr, .1), p90: quantile(arr, .9),
      worst: Math.min.apply(null, arr), best: Math.max.apply(null, arr)
    };
  }

  /** 신호 이후 h거래일 수익률·경로상 최저점(MAE) 분포 */
  function forwardStudy(al, idxs, horizons) {
    const p = al.px, res = {};
    for (const h of horizons) {
      const r = [], mae = [], dates = [];
      for (const i of idxs) {
        if (i + h >= p.length) continue;
        let m = Infinity; for (let j = i + 1; j <= i + h; j++) if (p[j] < m) m = p[j];
        r.push(p[i + h] / p[i] - 1); mae.push(Math.min(0, m / p[i] - 1)); dates.push(al.dates[i]);   // 한 번도 안 빠졌으면 0
      }
      const s = summarize(r);
      res[h] = s ? Object.assign(s, {
        maeMean: mean(mae), maeMedian: quantile(mae, .5), maeWorst: Math.min.apply(null, mae),
        mae30: mae.filter(x => x <= -0.3).length / mae.length,
        mae50: mae.filter(x => x <= -0.5).length / mae.length,
        returns: r, maes: mae, dates
      }) : null;
    }
    return res;
  }

  /** 모든 날을 신호로 본 기준선 (겹치는 구간이라 표본이 독립이 아님에 주의) */
  function baselineStudy(al, horizons) {
    const idxs = []; for (let i = 0; i < al.n; i++) idxs.push(i);
    const out = {};
    for (const h of horizons) {
      const r = []; for (let i = 0; i + h < al.n; i++) r.push(al.px[i + h] / al.px[i] - 1);
      out[h] = summarize(r);
    }
    return out;
  }

  /** 공탐 구간별 선행수익 */
  const BANDS = [[0, 10, '0~10 (패닉)'], [10, 25, '10~25 (극단적 공포)'], [25, 45, '25~45 (공포)'], [45, 56, '45~55 (중립)'], [56, 76, '56~75 (탐욕)'], [76, 101, '76~100 (극단적 탐욕)']];
  function bucketStudy(al, horizons) {
    return BANDS.map(([lo, hi, label]) => {
      const row = { label, lo, hi, days: 0, h: {} };
      for (let i = 0; i < al.n; i++) if (al.fg[i] >= lo && al.fg[i] < hi) row.days++;
      for (const h of horizons) {
        const r = []; for (let i = 0; i + h < al.n; i++) if (al.fg[i] >= lo && al.fg[i] < hi) r.push(al.px[i + h] / al.px[i] - 1);
        row.h[h] = summarize(r);
      }
      return row;
    });
  }

  /* ---------- 오늘 상태 / 닮은 날 ---------- */
  function nowSummary(al, fgAll) {
    const i = al.n - 1; if (i < 0) return null;
    const hh = rollingMax(al.px, TRADING_DAYS), m200 = sma(al.px, 200);
    const fgNow = fgAll.values[fgAll.values.length - 1];
    const rank = fgAll.values.filter(v => v <= fgNow).length / fgAll.values.length;
    let run = 0; for (let k = fgAll.values.length - 1; k >= 0 && fgAll.values[k] < 25; k--) run++;
    const ret = h => i - h >= 0 ? al.px[i] / al.px[i - h] - 1 : null;
    return {
      fgDate: fgAll.dates[fgAll.values.length - 1], fg: fgNow, rating: ratingOf(fgNow), percentile: rank, extremeRun: run,
      pxDate: al.dates[i], close: al.px[i], ddFromHigh: al.px[i] / hh[i] - 1,
      vsMA200: m200[i] ? al.px[i] / m200[i] - 1 : null, r5: ret(5), r20: ret(20), r60: ret(60)
    };
  }

  /** 오늘과 비슷한 날 찾기. ref={fg,d5,d20} 를 주면 그 값을 "오늘"로 써요(가격이 오래됐어도 공탐 최신값 기준으로 찾을 수 있어요). */
  function analogs(al, k, spacing, horizons, ref) {
    k = k || 8; spacing = spacing || 15; horizons = horizons || [20, 60, 120];
    const n = al.n; if (n < 40) return [];
    let f0, d5, d20, last;
    if (ref) { f0 = ref.fg; d5 = ref.d5; d20 = ref.d20; last = n - 1; }
    else { const i0 = n - 1; f0 = al.fg[i0]; d5 = al.fg[i0] - al.fg[i0 - 5]; d20 = al.fg[i0] - al.fg[i0 - 20]; last = i0 - 6; }
    const cands = [];
    for (let i = 20; i <= last; i++) {
      const dist = Math.abs(al.fg[i] - f0) + 0.5 * Math.abs((al.fg[i] - al.fg[i - 5]) - d5) + 0.25 * Math.abs((al.fg[i] - al.fg[i - 20]) - d20);
      cands.push([dist, i]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    const picked = [];
    for (const [dist, i] of cands) {
      if (picked.every(q => Math.abs(q.i - i) >= spacing)) {
        const fwd = {}; for (const h of horizons) fwd[h] = i + h < n ? al.px[i + h] / al.px[i] - 1 : null;
        picked.push({ i, date: al.dates[i], fg: al.fg[i], dist, fwd });
      }
      if (picked.length >= k) break;
    }
    return picked.map(({ date, fg, dist, fwd }) => ({ date, fg, dist, fwd }));
  }

  /* ---------- 전략 시뮬레이션 ---------- */
  function irr(flows, T) {      // flows[k]=현금흐름, T[k]=연 단위 시점. 이분법
    const f = r => flows.reduce((s, cf, k) => s + cf / Math.pow(1 + r, T[k]), 0);
    let lo = -0.99, hi = 100; const flo = f(lo), fhi = f(hi);
    if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
    for (let it = 0; it < 200; it++) { const mid = (lo + hi) / 2; const fm = f(mid); if ((fm > 0) === (flo > 0)) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  /** 적립식. mode: 'always' 정액 | 'fearOnly' 공탐<thr 일 때만 | 'weighted' 공탐 구간별 배수 */
  function dcaSim(al, o) {
    const s = Math.max(0, idxGE(al.dates, o.start || al.dates[0])); let e = idxLE(al.dates, o.end || al.dates[al.n - 1]);
    if (e < 0) e = al.n - 1;
    const every = o.every || 5, amt = o.amount || 100;
    const mult = v => {
      if (o.mode === 'always') return 1;
      if (o.mode === 'fearOnly') return v < o.thr ? (o.mult || 1) : 0;
      const w = o.weights || [[25, 2], [45, 1], [56, 1], [76, 0.5], [101, 0]];     // [상한, 배수]
      for (const [mx, m] of w) if (v < mx) return m;
      return 0;
    };
    let shares = 0, invested = 0, buys = 0, minRatio = Infinity, minRatioDate = null;
    const flows = [], T = [], curve = [];
    for (let i = s; i <= e; i++) {
      if ((i - s) % every === 0) {
        const m = mult(al.fg[i]);
        if (m > 0) { const a = amt * m; shares += a / al.px[i]; invested += a; buys++; flows.push(-a); T.push((i - s) / TRADING_DAYS); }
      }
      const v = shares * al.px[i];
      if (invested > 0) { const r = v / invested - 1; if (r < minRatio) { minRatio = r; minRatioDate = al.dates[i]; } }
      curve.push({ date: al.dates[i], value: v, invested });
    }
    const finalV = shares * al.px[e];
    flows.push(finalV); T.push((e - s) / TRADING_DAYS);
    return {
      invested, finalValue: finalV, multiple: invested ? finalV / invested : null, buys,
      irr: invested ? irr(flows, T) : null, avgCost: shares ? invested / shares : null,
      worstUnrealized: isFinite(minRatio) ? minRatio : null, worstDate: minRatioDate, curve,
      start: al.dates[s], end: al.dates[e], endClose: al.px[e]
    };
  }

  /** 공탐 스위치: 공탐 ≤ entry 에서 진입, ≥ exit 에서 청산. 현금 수익률은 0으로 둬요.
   *  lag=1: 신호가 난 날 종가에 체결(공탐이 장중에 거의 확정된다고 보는 낙관적 가정)
   *  lag=2: 신호 다음 거래일 종가에 체결(보수적, 기본값) */
  function switchSim(al, o) {
    const s = Math.max(1, idxGE(al.dates, o.start || al.dates[0])); let e = idxLE(al.dates, o.end || al.dates[al.n - 1]);
    if (e < 0) e = al.n - 1;
    const lag = o.lag == null ? 2 : o.lag;
    const pos = new Array(al.n).fill(0); let inM = false;
    for (let i = s - 1; i <= e; i++) {
      if (!inM && al.fg[i] <= o.entry) inM = true;
      else if (inM && al.fg[i] >= o.exit) inM = false;
      if (i + lag <= e && i + lag >= s) pos[i + lag] = inM ? 1 : 0;   // pos[t]=1 이면 t일 수익률을 먹어요
    }
    let eq = 1, bh = 1, peak = 1, bpeak = 1, mdd = 0, bmdd = 0, inDays = 0;
    const curve = [];
    for (let i = s; i <= e; i++) {
      const r = al.px[i] / al.px[i - 1] - 1;
      if (pos[i]) { eq *= 1 + r; inDays++; }
      bh *= 1 + r;
      if (eq > peak) peak = eq; if (bh > bpeak) bpeak = bh;
      mdd = Math.min(mdd, eq / peak - 1); bmdd = Math.min(bmdd, bh / bpeak - 1);
      curve.push({ date: al.dates[i], strat: eq, bh });
    }
    // 거래 목록: pos==1 이 이어진 구간 [a..b]. 진입가=a-1일 종가, 청산가=b일 종가
    const trades = [];
    for (let i = s; i <= e; i++) {
      if (!pos[i] || pos[i - 1] && i > s) continue;
      let b = i; while (b + 1 <= e && pos[b + 1]) b++;
      const a = i, p0 = al.px[a - 1]; let m = p0;
      for (let j = a - 1; j <= b; j++) if (al.px[j] < m) m = al.px[j];
      trades.push({ entry: al.dates[a - 1], exit: al.dates[b], open: b === e, ret: al.px[b] / p0 - 1, mae: m / p0 - 1, days: b - (a - 1) });
      i = b;
    }
    const years = (e - s + 1) / TRADING_DAYS;
    return {
      total: eq - 1, cagr: Math.pow(eq, 1 / years) - 1, mdd, bhTotal: bh - 1, bhCagr: Math.pow(bh, 1 / years) - 1, bhMdd: bmdd,
      timeIn: inDays / (e - s + 1), trades, winRate: trades.length ? trades.filter(t => t.ret > 0).length / trades.length : null,
      curve, start: al.dates[s], end: al.dates[e], years
    };
  }

  /* ---------- 공탐 × MDD ---------- */
  /** 전고점 대비 낙폭 시계열(≤0). win=null 이면 전 기간 고점, 숫자면 최근 win거래일 고점 */
  function ddSeries(px, win) {
    const out = new Array(px.length); let peak = -Infinity;
    const hh = win ? rollingMax(px, win) : null;
    for (let i = 0; i < px.length; i++) {
      if (px[i] > peak) peak = px[i];
      out[i] = px[i] / (hh ? hh[i] : peak) - 1;
    }
    return out;
  }
  /** 최대낙폭(MDD)과 그 고점·저점·회복일 */
  function maxDrawdown(dates, px) {
    let peak = px[0], peakI = 0, best = 0, bp = 0, bt = 0;
    for (let i = 1; i < px.length; i++) {
      if (px[i] > peak) { peak = px[i]; peakI = i; }
      const d = px[i] / peak - 1;
      if (d < best) { best = d; bp = peakI; bt = i; }
    }
    let rec = null; for (let i = bt + 1; i < px.length; i++) if (px[i] >= px[bp]) { rec = i; break; }
    return { mdd: best, peakDate: dates[bp], troughDate: dates[bt], recoverDate: rec == null ? null : dates[rec], recoverDays: rec == null ? null : rec - bt, fallDays: bt - bp };
  }
  function corr(a, b) {
    const n = Math.min(a.length, b.length); if (n < 3) return null;
    let sa = 0, sb = 0; for (let i = 0; i < n; i++) { sa += a[i]; sb += b[i]; }
    const ma = sa / n, mb = sb / n; let c = 0, va = 0, vb = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; c += x * y; va += x * x; vb += y * y; }
    return va > 0 && vb > 0 ? c / Math.sqrt(va * vb) : null;
  }
  /** corr(공탐[t], 낙폭[t+lag]). lag>0 이면 공탐이 먼저 움직이고 낙폭이 뒤따르는지, lag<0 이면 낙폭이 먼저인지 봐요 */
  function crossCorr(fg, dd, lags) {
    return lags.map(k => {
      const a = [], b = [];
      for (let i = 0; i < fg.length; i++) { const j = i + k; if (j >= 0 && j < dd.length) { a.push(fg[i]); b.push(dd[j]); } }
      return { lag: k, r: corr(a, b) };
    });
  }
  /** 공탐 구간 × 낙폭 구간 별 이후 h거래일 성과. ddBands=[[lo,hi,label],…] (낙폭은 음수, lo<=dd<hi) */
  function matrixStudy(al, ddBands, h, ddWin) {
    const dd = ddSeries(al.px, ddWin || null);
    return BANDS.map(([lo, hi, label]) => ({
      label, cells: ddBands.map(([dlo, dhi, dlabel]) => {
        const idxs = []; for (let i = 0; i < al.n; i++) if (al.fg[i] >= lo && al.fg[i] < hi && dd[i] >= dlo && dd[i] < dhi) idxs.push(i);
        const st = forwardStudy(al, idxs, [h])[h];
        return { label: dlabel, days: idxs.length, n: st ? st.n : 0, median: st ? st.median : null, win: st ? st.win : null, maeMedian: st ? st.maeMedian : null };
      })
    }));
  }
  /** 공탐 구간별 "얼마나 깊이 빠져 있었나 + 이후 얼마나 더 빠졌나" */
  function bucketDd(al, h, ddWin) {
    const dd = ddSeries(al.px, ddWin || null);
    return BANDS.map(([lo, hi, label]) => {
      const idxs = [], d = [];
      for (let i = 0; i < al.n; i++) if (al.fg[i] >= lo && al.fg[i] < hi) { idxs.push(i); d.push(dd[i]); }
      const st = forwardStudy(al, idxs, [h])[h];
      return {
        label, days: idxs.length, ddMedian: d.length ? quantile(d, .5) : null, ddMean: mean(d), ddWorst: d.length ? Math.min.apply(null, d) : null,
        deep50: d.length ? d.filter(x => x <= -0.5).length / d.length : null, fwd: st
      };
    });
  }
  /** 스위치 전략 격자: 진입×청산 임계값별 연환산수익·MDD·칼마(연환산/|MDD|) */
  function switchGrid(al, entries, exits, o) {
    const rows = []; let bh = null;
    for (const en of entries) for (const ex of exits) {
      if (ex <= en) continue;
      const r = switchSim(al, Object.assign({}, o || {}, { entry: en, exit: ex }));
      bh = bh || { cagr: r.bhCagr, mdd: r.bhMdd, total: r.bhTotal, calmar: r.bhMdd < 0 ? r.bhCagr / -r.bhMdd : null };
      rows.push({ entry: en, exit: ex, cagr: r.cagr, mdd: r.mdd, total: r.total, timeIn: r.timeIn, trades: r.trades.length, calmar: r.mdd < 0 ? r.cagr / -r.mdd : null });
    }
    return { rows, bh };
  }

  return {
    ddSeries, maxDrawdown, corr, crossCorr, matrixStudy, bucketDd, switchGrid,
    parseSeries, align, findEpisodes, episodeStats, signalIdx, buildCond, forwardStudy, baselineStudy, bucketStudy,
    nowSummary, analogs, dcaSim, switchSim, ratingOf, rollingMax, sma, quantile, mean, idxLE, idxGE, irr, BANDS, TRADING_DAYS
  };
});
