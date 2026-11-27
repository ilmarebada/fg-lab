/* 공탐 랩 UI — 모든 계산은 engine.js, 여기는 화면과 차트만 담당해요. */
(function () {
  'use strict';
  const E = window.FGEngine;
  const H = [20, 60, 120, 250];
  const S = { fg: null, px: {}, src: {}, events: { episodes: [], markers: [] }, tickers: [], ticker: null, tab: 'today', ui: {}, charts: {}, alCache: null };

  /* ---------- 도우미 ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (x, d) => (x == null || !isFinite(x)) ? '—' : Number(x).toFixed(d == null ? 1 : d);
  const pct = (x, d) => (x == null || !isFinite(x)) ? '—' : (x >= 0 ? '+' : '') + (x * 100).toFixed(d == null ? 1 : d) + '%';
  const pctP = (x, d) => (x == null || !isFinite(x)) ? '—' : (x * 100).toFixed(d == null ? 0 : d) + '%';
  const cls = x => (x == null || !isFinite(x)) ? 'mut' : x > 0 ? 'pos' : x < 0 ? 'neg' : '';
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const money = x => x == null ? '—' : Math.round(x).toLocaleString('ko-KR');
  const dayDiff = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* noop */ } }
  };
  const pc = (x, d) => `<span class="${cls(x)}">${pct(x, d)}</span>`;

  async function loadText(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(url + ' → ' + r.status);
    return r.text();
  }

  /* ---------- 데이터 ---------- */
  function getAl() {
    const px = S.px[S.ticker]; if (!px) return null;
    const key = S.ticker + ':' + px.dates.length + ':' + px.dates[px.dates.length - 1] + ':' + S.fg.dates.length;
    if (!S.alCache || S.alCache.key !== key) S.alCache = { key, al: E.align(S.fg, px) };
    return S.alCache.al;
  }
  function pxLast() { const p = S.px[S.ticker]; return p ? p.dates[p.dates.length - 1] : null; }
  function fgLast() { return S.fg.dates[S.fg.dates.length - 1]; }

  function applyUploads() {
    for (const t of S.tickers) {
      const raw = store.get('fgl_px_' + t);
      if (!raw) continue;
      try { const o = JSON.parse(raw); if (o.dates && o.values) { S.px[t] = o; S.src[t] = '업로드'; } } catch (e) { /* ignore */ }
    }
  }

  async function init() {
    try { S.fg = E.parseSeries(await loadText('data/fear-greed.csv'), 'fg'); }
    catch (e) { fatal('공탐 데이터를 불러오지 못했어요 (' + esc(e.message) + '). 파일로 직접 열었다면 폴더에서 `python -m http.server` 로 실행해 주세요.'); return; }
    try { S.events = JSON.parse(await loadText('data/events.json')); } catch (e) { /* 메모 없이 진행 */ }
    let man = { tickers: ['SOXL', 'TQQQ'] };
    try { man = JSON.parse(await loadText('data/manifest.json')); } catch (e) { /* 기본값 */ }
    S.manifest = man; S.tickers = (man.tickers || ['SOXL', 'TQQQ']).slice();
    for (const t of Array.from(S.tickers)) {
      try { S.px[t] = E.parseSeries(await loadText('data/prices/' + t + '.csv'), 'price'); S.src[t] = '저장소'; }
      catch (e) { S.px[t] = null; }
    }
    applyUploads();
    S.ticker = store.get('fgl_ticker');
    if (!S.tickers.includes(S.ticker)) S.ticker = S.tickers.find(t => S.px[t]) || S.tickers[0];
    buildTickerSelect(); bindTabs(); render();
  }

  function fatal(msg) { const b = $('#banner'); b.hidden = false; b.innerHTML = msg; }

  function buildTickerSelect() {
    const sel = $('#ticker');
    sel.innerHTML = S.tickers.map(t => `<option value="${esc(t)}">${esc(t)}${S.px[t] ? '' : ' (데이터 없음)'}</option>`).join('');
    sel.value = S.ticker;
    sel.onchange = () => { S.ticker = sel.value; store.set('fgl_ticker', S.ticker); S.ui = {}; render(); };
  }

  function bindTabs() {
    $$('#tabs button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; render(); window.scrollTo({ top: 0 }); });
  }

  /* ---------- 차트 ---------- */
  function mkChart(id, cfg) {
    const el = document.getElementById(id); if (!el) return null;
    if (S.charts[id]) S.charts[id].destroy();
    Chart.defaults.color = css('--muted'); Chart.defaults.borderColor = css('--line');
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    S.charts[id] = new Chart(el.getContext('2d'), cfg);
    return S.charts[id];
  }
  const shadePlugin = {
    id: 'fearShade',
    beforeDatasetsDraw(chart, _a, opt) {
      if (!opt) return;
      const { ctx, chartArea: ca, scales } = chart; if (!scales.x) return;
      ctx.save();
      ctx.fillStyle = css('--fear');
      for (const [a, b] of (opt.ranges || [])) {
        const x1 = scales.x.getPixelForValue(a), x2 = scales.x.getPixelForValue(b);
        ctx.fillRect(Math.min(x1, x2) - 0.5, ca.top, Math.abs(x2 - x1) + 1, ca.bottom - ca.top);
      }
      ctx.strokeStyle = css('--muted'); ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      for (const m of (opt.markers || [])) {
        const x = scales.x.getPixelForValue(m.idx);
        ctx.beginPath(); ctx.moveTo(x, ca.top); ctx.lineTo(x, ca.bottom); ctx.stroke();
      }
      if (opt.hl != null) { ctx.strokeStyle = css('--accent'); ctx.setLineDash([]); ctx.lineWidth = 1.5; const x = scales.x.getPixelForValue(opt.hl); ctx.beginPath(); ctx.moveTo(x, ca.top); ctx.lineTo(x, ca.bottom); ctx.stroke(); }
      ctx.restore();
    }
  };

  /** 가격(왼쪽)+공탐(오른쪽) 차트. close 가 null 이면 공탐만 그려요. */
  function drawPriceFg(id, o) {
    const n = o.dates.length, ranges = [];
    let s = null;
    for (let i = 0; i < n; i++) {
      if (o.fg[i] < o.thr) { if (s === null) s = i; } else if (s !== null) { ranges.push([s, i - 1]); s = null; }
    }
    if (s !== null) ranges.push([s, n - 1]);
    const mset = new Map((S.events.markers || []).map(m => [m.date, m.label]));
    const markers = []; o.dates.forEach((d, i) => { if (mset.has(d)) markers.push({ idx: i, label: mset.get(d) }); });
    const ds = [];
    if (o.close) ds.push({ label: o.label, data: o.close, yAxisID: 'y', borderColor: css('--c1'), borderWidth: 1.6, pointRadius: 0, tension: 0 });
    ds.push({ label: '공탐', data: o.fg, yAxisID: 'y2', borderColor: css('--c2'), borderWidth: 1, pointRadius: 0, tension: 0 });
    const scales = {
      x: { ticks: { maxTicksLimit: 7, callback(v) { const d = o.dates[v]; return d ? d.slice(0, 7) : ''; } }, grid: { display: false } },
      y2: { position: 'right', min: 0, max: 100, grid: { drawOnChartArea: false }, ticks: { stepSize: 25 } }
    };
    if (o.close) scales.y = { type: o.log ? 'logarithmic' : 'linear', position: 'left', ticks: { callback: v => (+v).toPrecision(3) } };
    else scales.y2.position = 'left';
    mkChart(id, {
      type: 'line', data: { labels: o.dates, datasets: ds },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12 } },
          fearShade: { ranges, markers, hl: o.hl },
          tooltip: { callbacks: { title(items) { const i = items[0].dataIndex, mk = markers.find(m => m.idx === i); return o.dates[i] + (mk ? '  · ' + mk.label : ''); } } }
        }
      },
      plugins: [shadePlugin]
    });
  }

  function drawLines(id, labels, sets, opt) {
    opt = opt || {};
    mkChart(id, {
      type: 'line', data: { labels, datasets: sets.map((s, i) => ({ label: s.label, data: s.data, borderColor: s.color || css('--c' + (i + 1)), borderWidth: 1.6, pointRadius: 0, tension: 0, borderDash: s.dash || [] })) },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { x: { ticks: { maxTicksLimit: 7, callback(v) { const d = labels[v]; return d ? d.slice(0, 7) : ''; } }, grid: { display: false } }, y: { type: opt.log ? 'logarithmic' : 'linear' } },
        plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } }
      }
    });
  }

  function drawHist(id, returns, label) {
    const lo = -1, hi = 3, w = 0.1; const nb = Math.round((hi - lo) / w);
    const bins = new Array(nb).fill(0);
    for (const r of returns) { let k = Math.floor((Math.min(Math.max(r, lo), hi - 1e-9) - lo) / w); bins[k]++; }
    const labels = bins.map((_, k) => { const a = lo + k * w; return Math.round(a * 100) + '%'; });
    mkChart(id, {
      type: 'bar', data: { labels, datasets: [{ label, data: bins, backgroundColor: bins.map((_, k) => (lo + k * w) >= 0 ? css('--pos') : css('--neg')), borderWidth: 0 }] },
      options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 10 }, grid: { display: false } }, y: { ticks: { precision: 0 } } } }
    });
  }

  /* ---------- 공통 화면 조각 ---------- */
  function noPriceCard() {
    return `<div class="card"><h2>${esc(S.ticker)} 가격 데이터가 아직 없어요</h2>
      <p class="note">두 가지 중 하나로 채울 수 있어요.</p>
      <ol class="note"><li><b>자동</b>: 저장소에서 <code>python scripts/update_data.py</code> 를 한 번 실행하거나 GitHub Actions의 <i>Update data</i> 워크플로를 실행하세요.</li>
      <li><b>수동</b>: Yahoo Finance에서 ${esc(S.ticker)} 과거 데이터를 CSV로 받아 <b>데이터</b> 탭에서 올리세요(브라우저 안에서만 처리돼요).</li></ol></div>`;
  }

  function staleBanner() {
    const b = $('#banner'); b.hidden = true; b.innerHTML = '';
    const pl = pxLast(); if (!pl) return;
    const gap = dayDiff(pl, fgLast());
    if (gap > 7) {
      b.hidden = false;
      b.innerHTML = `<b>${esc(S.ticker)} 가격은 ${esc(pl)}까지만 있어요</b> (공탐은 ${esc(fgLast())}까지). 최신 분석이 필요하면 데이터를 갱신하세요 — <a href="#" id="goData">데이터 탭</a>`;
      const a = $('#goData'); if (a) a.onclick = e => { e.preventDefault(); S.tab = 'data'; render(); };
    }
  }

  function note(txt) { return `<p class="note">${txt}</p>`; }
  function matchNotes(ep) { return (S.events.episodes || []).filter(n => n.from <= ep.end && n.to >= ep.start); }

  /* ---------- 탭: 오늘 ---------- */
  function renderToday() {
    const root = $('#tab-today');
    const fgv = S.fg.values, fgd = S.fg.dates, n = fgv.length;
    const now = fgv[n - 1], rank = fgv.filter(v => v <= now).length / n;
    let run = 0; for (let k = n - 1; k >= 0 && fgv[k] < 25; k--) run++;
    const px = S.px[S.ticker];
    const range = S.ui.range || '3Y';
    let h = `<div class="card"><h2>공포탐욕지수 · ${esc(fgd[n - 1])}</h2><div class="grid">
      <div class="stat"><div class="k">공탐</div><div class="v">${num(now, 1)}</div><div class="s"><span class="badge ${now < 25 ? 'ef' : ''}">${E.ratingOf(now)}</span></div></div>
      <div class="stat"><div class="k">2011년 이후 백분위</div><div class="v">${pctP(rank)}</div><div class="s">낮을수록 공포가 깊은 편</div></div>
      <div class="stat"><div class="k">극단적 공포 연속</div><div class="v">${run}일</div><div class="s">25 미만 연속 거래일</div></div>`;
    if (px) {
      const al = getAl(), ns = al && al.n > 260 ? E.nowSummary(al, S.fg) : null;
      if (ns) {
        h += `<div class="stat"><div class="k">${esc(S.ticker)} 종가 (${esc(ns.pxDate)})</div><div class="v">${num(ns.close, 2)}</div><div class="s">조정종가 기준</div></div>
        <div class="stat"><div class="k">52주 고점 대비</div><div class="v ${cls(ns.ddFromHigh)}">${pct(ns.ddFromHigh)}</div><div class="s">낙폭</div></div>
        <div class="stat"><div class="k">200일선 대비</div><div class="v ${cls(ns.vsMA200)}">${pct(ns.vsMA200)}</div><div class="s">이격</div></div>
        <div class="stat"><div class="k">최근 수익률</div><div class="v" style="font-size:15px">5일 ${pc(ns.r5)}<br>20일 ${pc(ns.r20)}<br>60일 ${pc(ns.r60)}</div></div>`;
      }
    }
    h += `</div></div>`;
    if (!px) { root.innerHTML = h + noPriceCard(); return; }
    h += `<div class="card"><div class="controls" style="justify-content:space-between"><h3 style="margin:0">${esc(S.ticker)} 가격 × 공탐 <span class="note">(붉은 음영 = 공탐 25 미만, 점선 = 주요 사건)</span></h3>
      <div><span class="seg" id="rangeSeg">${['1Y', '3Y', '5Y', '전체'].map(r => `<button data-r="${r}" class="${r === range ? 'on' : ''}">${r}</button>`).join('')}</span>
      <span class="seg"><button id="logBtn" class="${S.ui.log === false ? '' : 'on'}">로그</button></span></div></div>
      <div class="chartbox tall"><canvas id="ch-today"></canvas></div></div>`;
    h += `<div class="card" id="analogBox"></div>`;
    root.innerHTML = h;
    $$('#rangeSeg button').forEach(b => b.onclick = () => { S.ui.range = b.dataset.r; renderToday(); });
    $('#logBtn').onclick = () => { S.ui.log = S.ui.log === false; renderToday(); };
    const al = getAl();
    if (!al || al.n < 30) { $('#analogBox').innerHTML = '<p class="note">가격과 공탐이 겹치는 기간이 너무 짧아요.</p>'; return; }
    const keep = { '1Y': 252, '3Y': 756, '5Y': 1260, '전체': al.n }[range];
    const s0 = Math.max(0, al.n - keep);
    drawPriceFg('ch-today', { dates: al.dates.slice(s0), close: al.px.slice(s0), fg: al.fg.slice(s0), thr: 25, log: S.ui.log !== false, label: S.ticker });
    // 닮은 날: 공탐 최신값을 "오늘"로 사용
    const ref = { fg: now, d5: now - fgv[n - 6], d20: now - fgv[n - 21] };
    const an = E.analogs(al, 8, 15, [20, 60, 120], ref);
    const med = h2 => { const a = an.map(x => x.fwd[h2]).filter(x => x != null); return a.length ? E.quantile(a, .5) : null; };
    $('#analogBox').innerHTML = `<h3>오늘과 비슷했던 날 (공탐 수준 + 최근 5·20일 변화가 비슷한 날, 서로 15거래일 이상 간격)</h3>
      <div class="tablewrap"><table><thead><tr><th>날짜</th><th>그날 공탐</th><th>20일 후</th><th>60일 후</th><th>120일 후</th></tr></thead><tbody>
      ${an.map(x => `<tr><td>${x.date}</td><td>${num(x.fg, 1)}</td><td>${pc(x.fwd[20])}</td><td>${pc(x.fwd[60])}</td><td>${pc(x.fwd[120])}</td></tr>`).join('')}
      <tr><td><b>중앙값</b></td><td></td><td>${pc(med(20))}</td><td>${pc(med(60))}</td><td>${pc(med(120))}</td></tr></tbody></table></div>
      ${note('표본이 8개뿐이라 참고용이에요. 가격이 오래된 데이터라면 "오늘" 기준이 공탐 최신값이고, 수익률은 가격 데이터가 있는 날까지만 계산돼요.')}`;
  }

  /* ---------- 탭: 구간 탐색 ---------- */
  function epUI() { return Object.assign({ thr: 25, minLen: 5, gap: 0, sort: 'recent', sel: null }, S.ui.ep || {}); }

  function renderEpisodes() {
    const root = $('#tab-episodes'); const u = epUI(); S.ui.ep = u;
    const px = S.px[S.ticker];
    let eps = E.findEpisodes(S.fg, { thr: u.thr, minLen: u.minLen, gap: u.gap }).map(ep => px ? E.episodeStats(px, ep, H) : Object.assign({ hasPx: false }, ep));
    const keyf = { recent: (a, b) => b.startIdx - a.startIdx, long: (a, b) => b.len - a.len, low: (a, b) => a.minFG - b.minFG, mae: (a, b) => (a.hasPx ? a.maeDuring : 9) - (b.hasPx ? b.maeDuring : 9) }[u.sort];
    eps.sort(keyf);
    const withPx = eps.filter(e => e.hasPx);
    const w60 = withPx.map(e => e.fromStart[60]).filter(x => x != null);
    let h = `<div class="card"><div class="controls">
      <label>극단적 공포 기준(미만)<input type="number" id="e-thr" value="${u.thr}" min="1" max="50" step="1"></label>
      <label>최소 길이(거래일)<input type="number" id="e-min" value="${u.minLen}" min="1" max="60"></label>
      <label>끊김 허용(거래일)<input type="number" id="e-gap" value="${u.gap}" min="0" max="10"></label>
      <label>정렬<select id="e-sort"><option value="recent">최신순</option><option value="long">긴 순</option><option value="low">공탐 최저순</option><option value="mae">구간 중 낙폭 큰 순</option></select></label>
      <button class="btn" id="e-go">적용</button></div>
      ${note('<b>끊김 허용</b>: 공탐이 25 위로 잠깐 튄 날이 N거래일 이내면 같은 구간으로 이어 붙여요. 기본 0은 엄격한 연속 기준이에요.')}</div>`;
    h += `<div class="card"><h3>${eps.length}개 구간 ${px ? `· ${esc(S.ticker)} 가격이 있는 구간 ${withPx.length}개` : ''}</h3>`;
    if (!px) h += note(`${esc(S.ticker)} 가격 데이터가 없어서 공탐 기준 정보만 보여요.`);
    if (w60.length) h += note(`시작일에 샀다면 60거래일 뒤 수익이 플러스였던 비율 <b>${pctP(w60.filter(x => x > 0).length / w60.length)}</b> · 중앙값 <b>${pct(E.quantile(w60, .5))}</b> · 구간 중 평균 최대낙폭 <b>${pct(E.mean(withPx.map(e => e.maeDuring)))}</b>`);
    h += `<div class="tablewrap"><table><thead><tr><th>구간</th><th>거래일</th><th>최저 공탐</th><th>구간 수익</th><th>구간 중 낙폭</th><th>시작+60일</th><th>시작+120일</th><th class="l">무슨 일</th></tr></thead><tbody>`;
    eps.forEach((e, i) => {
      const ns = matchNotes(e), t = ns.length ? ns[0].title : '—';
      h += `<tr class="click ${u.sel === e.start ? 'sel' : ''}" data-i="${i}"><td>${e.start} ~ ${e.end}${e.ongoing ? ' ●' : ''}</td><td>${e.len}</td><td>${num(e.minFG, 1)}</td>
        <td>${e.hasPx ? pc(e.retDuring) : '—'}</td><td>${e.hasPx ? pc(e.maeDuring) : '—'}</td><td>${e.hasPx ? pc(e.fromStart[60]) : '—'}</td><td>${e.hasPx ? pc(e.fromStart[120]) : '—'}</td><td class="l">${esc(t)}</td></tr>`;
    });
    h += `</tbody></table></div>${note('● 표시는 아직 진행 중인 구간이에요. 줄을 누르면 아래에 자세히 보여요.')}</div><div id="epDetail"></div>`;
    root.innerHTML = h;
    $('#e-sort').value = u.sort;
    const apply = () => { S.ui.ep = Object.assign(u, { thr: +$('#e-thr').value || 25, minLen: +$('#e-min').value || 1, gap: +$('#e-gap').value || 0, sort: $('#e-sort').value, sel: null }); renderEpisodes(); };
    $('#e-go').onclick = apply; $('#e-sort').onchange = apply;
    $$('#tab-episodes tr.click').forEach(tr => tr.onclick = () => { const e = eps[+tr.dataset.i]; u.sel = e.start; $$('#tab-episodes tr.click').forEach(r => r.classList.remove('sel')); tr.classList.add('sel'); showEpisode(e); });
    const pre = eps.find(e => e.start === u.sel); if (pre) showEpisode(pre);
  }

  function showEpisode(e) {
    const box = $('#epDetail'); const u = epUI(); const ns = matchNotes(e); const al = getAl();
    let h = `<div class="card"><h2>${e.start} ~ ${e.end} <span class="note">(${e.len}거래일 · 최저 공탐 ${num(e.minFG, 1)} @ ${e.minDate})</span></h2>`;
    if (ns.length) {
      for (const n of ns) {
        const cf = { high: '확인됨', medium: '널리 알려진 사건 · 재확인 권장', low: '원인 불명확' }[n.confidence] || '';
        h += `<div class="what"><h3>${esc(n.title)}</h3><p>${esc(n.what)}</p>${n.after ? `<p><b>이후</b> ${esc(n.after)}</p>` : ''}
          <div class="tags">${(n.tags || []).map(t => `<span>${esc(t)}</span>`).join('')}${cf ? `<span>${esc(cf)}</span>` : ''}</div>
          ${(n.sources || []).length ? `<div class="src">${n.sources.map(s => `<a href="${esc(s)}" target="_blank" rel="noopener noreferrer">${esc(s)}</a>`).join('')}</div>` : ''}</div>`;
      }
    } else h += note('이 구간에 대한 메모가 아직 없어요. <code>data/events.json</code> 에 추가하면 여기에 보여요.');
    if (e.hasPx) {
      h += `<div class="grid" style="margin-top:10px">
        <div class="stat"><div class="k">구간 수익 (시작→끝)</div><div class="v ${cls(e.retDuring)}">${pct(e.retDuring)}</div></div>
        <div class="stat"><div class="k">구간 중 최대 낙폭</div><div class="v ${cls(e.maeDuring)}">${pct(e.maeDuring)}</div></div>
        <div class="stat"><div class="k">시작일에 샀다면 최저점</div><div class="v ${cls(e.troughRet)}">${pct(e.troughRet)}</div><div class="s">${esc(e.troughDate)} (${e.troughDays}거래일 뒤)</div></div>
        <div class="stat"><div class="k">시작가 회복까지</div><div class="v">${e.recoverDays == null ? '아직' : e.recoverDays + '거래일'}</div></div>
        <div class="stat"><div class="k">시작 시점 52주 고점 대비</div><div class="v ${cls(e.ddAtStart)}">${pct(e.ddAtStart)}</div></div></div>
        <div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>기준</th>${H.map(x => `<th>+${x}일</th>`).join('')}</tr></thead><tbody>
        <tr><td>구간 시작일 매수</td>${H.map(x => `<td>${pc(e.fromStart[x])}</td>`).join('')}</tr>
        <tr><td>구간 종료일 매수</td>${H.map(x => `<td>${pc(e.fromEnd[x])}</td>`).join('')}</tr>
        <tr><td>구간 중 최저점 매수</td>${H.map(x => `<td>${pc(e.fromTrough[x])}</td>`).join('')}</tr></tbody></table></div>
        ${note('"구간 중 최저점 매수"는 사후적으로만 알 수 있는 값이라 현실에서 실행할 수 없어요. 시작일·종료일 매수와 비교해 얼마나 어려운 일인지 보는 용도예요.')}`;
    } else h += note(`${esc(S.ticker)} 가격 데이터가 이 구간을 덮지 않아요.`);
    h += `<div class="chartbox tall" style="margin-top:10px"><canvas id="ch-ep"></canvas></div></div>`;
    box.innerHTML = h;
    // 차트: 시작 30거래일 전 ~ 종료 120거래일 후
    if (al && e.hasPx) {
      const si = Math.max(0, E.idxGE(al.dates, e.start) - 30), ei = Math.min(al.n - 1, Math.max(E.idxLE(al.dates, e.end), 0) + 120);
      const a = al.dates.slice(si, ei + 1);
      drawPriceFg('ch-ep', { dates: a, close: al.px.slice(si, ei + 1), fg: al.fg.slice(si, ei + 1), thr: u.thr, log: true, label: S.ticker, hl: a.indexOf(e.start) });
    } else {
      const si = Math.max(0, e.startIdx - 30), ei = Math.min(S.fg.dates.length - 1, e.endIdx + 120);
      drawPriceFg('ch-ep', { dates: S.fg.dates.slice(si, ei + 1), close: null, fg: S.fg.values.slice(si, ei + 1), thr: u.thr, label: '', hl: e.startIdx - si });
    }
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------- 신호 규칙 UI 공통 ---------- */
  const RULES = [
    ['fg_below', '공탐이 X 아래로 처음 내려온 날'],
    ['fg_streak', '공탐이 X 아래로 N거래일 연속'],
    ['fg_recover', '공포(X 미만)였다가 X 위로 회복한 날'],
    ['dd', '52주 고점 대비 -D% 이하로 처음 내려온 날'],
    ['below_ma', '200일선 아래로 처음 내려온 날'],
    ['combo', '공탐 < X 이면서 52주 고점 대비 -D% 이하']
  ];
  function ruleFromUI(u) {
    const r = { type: u.type };
    if (['fg_below', 'fg_streak', 'fg_recover', 'combo'].includes(u.type)) r.thr = u.thr;
    if (u.type === 'fg_streak') r.n = u.n;
    if (u.type === 'fg_recover') r.lookback = u.lookback;
    if (['dd', 'combo'].includes(u.type)) r.pct = u.pct;
    if (u.type === 'below_ma') r.w = 200;
    return r;
  }
  function describeRule(r) {
    switch (r.type) {
      case 'fg_below': return `공탐 < ${r.thr} 첫 진입`;
      case 'fg_streak': return `공탐 < ${r.thr} 가 ${r.n}일 연속`;
      case 'fg_recover': return `공탐 < ${r.thr} 후 ${r.thr} 회복`;
      case 'dd': return `52주 고점 대비 -${r.pct}% 이하`;
      case 'below_ma': return '200일선 이탈';
      case 'combo': return `공탐 < ${r.thr} & 낙폭 -${r.pct}%`;
    }
    return r.type;
  }

  function statRow(label, st, extra) {
    if (!st) return `<tr><td>${label}</td><td colspan="${extra ? 11 : 8}" class="mut">표본 없음</td></tr>`;
    return `<tr><td>${label}</td><td>${st.n}</td><td>${pctP(st.win)}</td><td>${pc(st.median)}</td><td>${pc(st.mean)}</td><td>${pc(st.p10)}</td><td>${pc(st.p90)}</td><td>${pc(st.worst)}</td>
      ${extra ? `<td>${pc(st.maeMedian)}</td><td>${pc(st.maeWorst)}</td><td>${pctP(st.mae30)}</td><td>${pctP(st.mae50)}</td>` : ''}</tr>`;
  }

  /* ---------- 탭: 신호 스터디 ---------- */
  function renderSignal() {
    const root = $('#tab-signal'); const px = S.px[S.ticker];
    if (!px) { root.innerHTML = noPriceCard(); return; }
    const u = Object.assign({ type: 'fg_below', thr: 25, n: 3, lookback: 10, pct: 30, cool: 20, h: 60 }, S.ui.sig || {}); S.ui.sig = u;
    const al = getAl();
    if (!al || al.n < 100) { root.innerHTML = '<div class="card empty">가격과 공탐이 겹치는 기간이 너무 짧아요.</div>'; return; }
    let h = `<div class="card"><div class="controls">
      <label>신호 규칙<select id="s-type">${RULES.map(r => `<option value="${r[0]}">${r[1]}</option>`).join('')}</select></label>
      <label data-for="thr">공탐 X<input type="number" id="s-thr" value="${u.thr}" min="1" max="99"></label>
      <label data-for="n">연속 N일<input type="number" id="s-n" value="${u.n}" min="1" max="30"></label>
      <label data-for="lookback">회복 확인 창(일)<input type="number" id="s-lb" value="${u.lookback}" min="1" max="30"></label>
      <label data-for="pct">낙폭 D(%)<input type="number" id="s-pct" value="${u.pct}" min="5" max="90"></label>
      <label>신호 간 최소 간격(거래일)<input type="number" id="s-cool" value="${u.cool}" min="1" max="250"></label>
      <button class="btn" id="s-go">조회</button></div>
      ${note('신호가 난 날 <b>종가에 매수</b>했다고 가정하고, 이후 20·60·120·250거래일의 수익률과 그 사이 <b>최대 낙폭(MAE)</b>을 봐요. 같은 사건에서 신호가 연달아 나지 않도록 최소 간격을 둬요.')}</div>`;
    const rule = ruleFromUI(u);
    const idx = E.signalIdx(al, rule, u.cool);
    const st = E.forwardStudy(al, idx, H), base = E.baselineStudy(al, H);
    h += `<div class="card"><h3>${esc(S.ticker)} · ${esc(describeRule(rule))} → 신호 ${idx.length}회 (${al.dates[0]} ~ ${al.dates[al.n - 1]})</h3>`;
    if (idx.length < 10) h += note('<b>표본이 10개 미만</b>이라 우연의 영향이 커요. 임계값을 완화하거나 간격을 줄여 보세요.');
    h += `<div class="tablewrap"><table><thead><tr><th>보유기간</th><th>표본</th><th>플러스 비율</th><th>중앙값</th><th>평균</th><th>하위 10%</th><th>상위 10%</th><th>최악</th><th>MAE 중앙값</th><th>MAE 최악</th><th>MAE ≤ -30%</th><th>MAE ≤ -50%</th></tr></thead><tbody>`;
    for (const x of H) h += statRow(`신호 후 ${x}일`, st[x], true);
    h += `</tbody></table></div>`;
    h += `<h3 style="margin-top:14px">기준선: 아무 날이나 샀다면 (같은 기간 모든 거래일)</h3><div class="tablewrap"><table><thead><tr><th>보유기간</th><th>표본</th><th>플러스 비율</th><th>중앙값</th><th>평균</th><th>하위 10%</th><th>상위 10%</th><th>최악</th></tr></thead><tbody>`;
    for (const x of H) h += statRow(`아무 날 +${x}일`, base[x], false);
    h += `</tbody></table></div>`;
    const diffs = H.map(x => (st[x] && base[x]) ? st[x].median - base[x].median : null);
    h += note(`<b>신호가 기준선보다 나은가?</b> 중앙값 차이: ${H.map((x, i) => `+${x}일 ${pc(diffs[i])}`).join(' · ')}. 기준선보다 낮으면, 이 규칙으로 산 시점이 그냥 아무 때나 산 것보다 나았다고 보기 어려워요. (기준선 표본은 겹치는 기간이라 독립이 아니에요.)`);
    h += `</div>`;
    h += `<div class="card"><div class="controls" style="justify-content:space-between"><h3 style="margin:0">신호 후 수익률 분포</h3><span class="seg" id="hSeg">${H.map(x => `<button data-h="${x}" class="${x === u.h ? 'on' : ''}">${x}일</button>`).join('')}</span></div><div class="chartbox"><canvas id="ch-hist"></canvas></div></div>`;
    h += `<div class="card"><details><summary>신호 날짜별 결과 (${idx.length}건)</summary><div class="tablewrap"><table><thead><tr><th>날짜</th><th>공탐</th><th>종가</th>${H.map(x => `<th>+${x}일</th>`).join('')}<th>60일 중 MAE</th></tr></thead><tbody>
      ${idx.map(i => { const r = x => i + x < al.n ? al.px[i + x] / al.px[i] - 1 : null; let m = Infinity; for (let j = i + 1; j <= Math.min(al.n - 1, i + 60); j++) if (al.px[j] < m) m = al.px[j]; return `<tr><td>${al.dates[i]}</td><td>${num(al.fg[i], 1)}</td><td>${num(al.px[i], 2)}</td>${H.map(x => `<td>${pc(r(x))}</td>`).join('')}<td>${pc(Math.min(0, m / al.px[i] - 1))}</td></tr>`; }).join('')}
      </tbody></table></div></details></div>`;
    root.innerHTML = h;
    $('#s-type').value = u.type;
    const sync = () => { $$('#tab-signal label[data-for]').forEach(l => { const f = l.dataset.for; const on = (f === 'thr' && ['fg_below', 'fg_streak', 'fg_recover', 'combo'].includes(u.type)) || (f === 'n' && u.type === 'fg_streak') || (f === 'lookback' && u.type === 'fg_recover') || (f === 'pct' && ['dd', 'combo'].includes(u.type)); l.style.display = on ? '' : 'none'; }); };
    sync();
    $('#s-type').onchange = () => { u.type = $('#s-type').value; sync(); };
    $('#s-go').onclick = () => { Object.assign(u, { type: $('#s-type').value, thr: +$('#s-thr').value || 25, n: +$('#s-n').value || 3, lookback: +$('#s-lb').value || 10, pct: +$('#s-pct').value || 30, cool: +$('#s-cool').value || 20 }); renderSignal(); };
    $$('#hSeg button').forEach(b => b.onclick = () => { u.h = +b.dataset.h; $$('#hSeg button').forEach(x => x.classList.toggle('on', x === b)); if (st[u.h]) drawHist('ch-hist', st[u.h].returns, '신호 수'); });
    if (st[u.h]) drawHist('ch-hist', st[u.h].returns, '신호 수');
  }

  /* ---------- 탭: 신호 비교 ---------- */
  function renderCompare() {
    const root = $('#tab-compare'); const px = S.px[S.ticker];
    if (!px) { root.innerHTML = noPriceCard(); return; }
    const al = getAl();
    if (!al || al.n < 300) { root.innerHTML = '<div class="card empty">가격과 공탐이 겹치는 기간이 너무 짧아요.</div>'; return; }
    const cool = (S.ui.cmpCool = S.ui.cmpCool || 20);
    const presets = [
      { type: 'fg_below', thr: 25 }, { type: 'fg_below', thr: 10 }, { type: 'fg_streak', thr: 25, n: 5 }, { type: 'fg_recover', thr: 25, lookback: 10 },
      { type: 'dd', pct: 20 }, { type: 'dd', pct: 30 }, { type: 'dd', pct: 40 }, { type: 'below_ma', w: 200 }, { type: 'combo', thr: 25, pct: 30 }
    ];
    let h = `<div class="card"><h3>${esc(S.ticker)} · "공탐"이 "가격 낙폭" 같은 단순 지표보다 나은 매수 신호였나?</h3>
      ${note('공탐은 주가 모멘텀·변동성 등을 섞어 만든 지수라서 <b>가격 낙폭과 겹치는 부분이 커요</b>. 그래서 같은 조건으로 낙폭·이동평균 신호와 나란히 놓고 비교해 봐요. 아래 숫자는 모두 신호일 종가 매수 기준이에요.')}
      <div class="controls"><label>신호 간 최소 간격(거래일)<input type="number" id="c-cool" value="${cool}" min="1" max="250"></label><button class="btn" id="c-go">다시 계산</button></div>
      <div class="tablewrap"><table><thead><tr><th class="l">신호</th><th>횟수</th><th>+60일 플러스</th><th>+60일 중앙값</th><th>+60일 MAE 중앙</th><th>+120일 플러스</th><th>+120일 중앙값</th><th>+120일 MAE 중앙</th></tr></thead><tbody>`;
    const base = E.baselineStudy(al, [60, 120]);
    for (const p of presets) {
      const idx = E.signalIdx(al, p, cool), st = E.forwardStudy(al, idx, [60, 120]);
      const a = st[60], b = st[120];
      h += `<tr><td class="l">${esc(describeRule(p))}</td><td>${idx.length}</td><td>${a ? pctP(a.win) : '—'}</td><td>${a ? pc(a.median) : '—'}</td><td>${a ? pc(a.maeMedian) : '—'}</td><td>${b ? pctP(b.win) : '—'}</td><td>${b ? pc(b.median) : '—'}</td><td>${b ? pc(b.maeMedian) : '—'}</td></tr>`;
    }
    h += `<tr><td class="l"><b>기준선(아무 날)</b></td><td>${al.n}</td><td>${pctP(base[60].win)}</td><td>${pc(base[60].median)}</td><td>—</td><td>${pctP(base[120].win)}</td><td>${pc(base[120].median)}</td><td>—</td></tr></tbody></table></div>
      ${note('횟수가 작은 줄(예: 10 미만)은 우연일 수 있어요. 기준선이 높으면 그 기간이 대체로 상승장이었다는 뜻이라, 신호가 기준선을 넘어야 "추가 정보"가 있다고 볼 수 있어요.')}</div>`;
    const bk = E.bucketStudy(al, [20, 60, 120]);
    h += `<div class="card"><h3>공탐 구간별 이후 수익률 (그 구간에 있던 모든 날 기준, 겹치는 기간 포함)</h3><div class="tablewrap"><table><thead><tr><th class="l">공탐 구간</th><th>일수</th><th>+20일 중앙</th><th>+60일 중앙</th><th>+60일 플러스</th><th>+120일 중앙</th><th>+120일 플러스</th></tr></thead><tbody>
      ${bk.map(r => `<tr><td class="l">${esc(r.label)}</td><td>${r.days}</td><td>${r.h[20] ? pc(r.h[20].median) : '—'}</td><td>${r.h[60] ? pc(r.h[60].median) : '—'}</td><td>${r.h[60] ? pctP(r.h[60].win) : '—'}</td><td>${r.h[120] ? pc(r.h[120].median) : '—'}</td><td>${r.h[120] ? pctP(r.h[120].win) : '—'}</td></tr>`).join('')}
      </tbody></table></div>${note('구간별 일수가 다르고 같은 사건의 연속된 날이 여러 번 들어가요. "공포일 때 평균적으로 더 올랐다"는 경향은 볼 수 있어도, 매수 시점을 정확히 알려 주진 않아요.')}</div>`;
    root.innerHTML = h;
    $('#c-go').onclick = () => { S.ui.cmpCool = +$('#c-cool').value || 20; renderCompare(); };
  }

  /* ---------- 탭: 전략 시뮬 ---------- */
  function renderStrategy() {
    const root = $('#tab-strategy'); const px = S.px[S.ticker];
    if (!px) { root.innerHTML = noPriceCard(); return; }
    const al = getAl();
    if (!al || al.n < 300) { root.innerHTML = '<div class="card empty">가격과 공탐이 겹치는 기간이 너무 짧아요.</div>'; return; }
    const u = Object.assign({ start: al.dates[0], end: al.dates[al.n - 1], amount: 100, every: 5, thr: 25, mult: 2, entry: 15, exit: 60, lag: 2 }, S.ui.st || {}); S.ui.st = u;
    let h = `<div class="card"><div class="controls">
      <label>시작일<input type="date" id="t-start" value="${u.start}" min="${al.dates[0]}" max="${al.dates[al.n - 1]}"></label>
      <label>종료일<input type="date" id="t-end" value="${u.end}" min="${al.dates[0]}" max="${al.dates[al.n - 1]}"></label>
      <button class="btn ghost" id="t-full">전체 기간</button></div>
      ${note(`분석 가능 기간: ${al.dates[0]} ~ ${al.dates[al.n - 1]} (공탐과 가격이 모두 있는 날)`)}</div>`;
    // A. 적립식
    const sims = [
      ['A. 정액 적립', E.dcaSim(al, { start: u.start, end: u.end, mode: 'always', amount: u.amount, every: u.every })],
      [`B. 공탐 < ${u.thr} 일 때만 ×${u.mult}`, E.dcaSim(al, { start: u.start, end: u.end, mode: 'fearOnly', thr: u.thr, mult: u.mult, amount: u.amount, every: u.every })],
      ['C. 공탐 가중 (<25 ×2, <45 ×1.5, 56 미만 ×1, <76 ×0.5, 이상 ×0)', E.dcaSim(al, { start: u.start, end: u.end, mode: 'weighted', weights: [[25, 2], [45, 1.5], [56, 1], [76, 0.5], [101, 0]], amount: u.amount, every: u.every })]
    ];
    h += `<div class="card"><h2>① 적립식: 공탐으로 매수 강도를 조절하면?</h2>
      <div class="controls"><label>1회 금액<input type="number" id="t-amt" value="${u.amount}" min="1"></label><label>매수 주기(거래일)<input type="number" id="t-every" value="${u.every}" min="1" max="60"></label>
      <label>B의 공탐 기준(미만)<input type="number" id="t-thr" value="${u.thr}" min="1" max="99"></label><label>B의 매수 배수<input type="number" id="t-mult" value="${u.mult}" min="0.1" step="0.5"></label><button class="btn" id="t-go1">계산</button></div>
      <div class="tablewrap"><table><thead><tr><th class="l">방식</th><th>매수 횟수</th><th>총 투입</th><th>평가금액</th><th>배수</th><th>연환산 수익률(IRR)</th><th>평단</th><th>최대 평가손실</th></tr></thead><tbody>
      ${sims.map(([n, r]) => `<tr><td class="l">${esc(n)}</td><td>${r.buys}</td><td>${money(r.invested)}</td><td>${money(r.finalValue)}</td><td>${r.multiple == null ? '—' : r.multiple.toFixed(2) + '배'}</td><td>${pc(r.irr)}</td><td>${num(r.avgCost, 2)}</td><td>${pc(r.worstUnrealized)}</td></tr>`).join('')}
      </tbody></table></div>
      ${note('투입액이 서로 다르므로 <b>배수·IRR·최대 평가손실</b>을 같이 봐야 해요. 공탐 신호 방식은 현금 대기 중 이자를 반영하지 않아요.')}
      <div class="chartbox"><canvas id="ch-dca"></canvas></div></div>`;
    // B. 스위치
    const sw = E.switchSim(al, { start: u.start, end: u.end, entry: u.entry, exit: u.exit, lag: u.lag });
    h += `<div class="card"><h2>② 공탐 스위치: 공포에 사서 탐욕에 팔면?</h2>
      <div class="controls"><label>진입: 공탐 ≤<input type="number" id="t-in" value="${u.entry}" min="0" max="99"></label><label>청산: 공탐 ≥<input type="number" id="t-out" value="${u.exit}" min="1" max="100"></label>
      <label>체결 시점<select id="t-lag"><option value="1">신호일 종가</option><option value="2">다음 거래일 종가(보수적)</option></select></label><button class="btn" id="t-go2">계산</button></div>
      <div class="grid" style="margin-top:10px">
        <div class="stat"><div class="k">스위치 총수익</div><div class="v ${cls(sw.total)}">${pct(sw.total, 0)}</div><div class="s">연환산 ${pct(sw.cagr)}</div></div>
        <div class="stat"><div class="k">그냥 보유 총수익</div><div class="v ${cls(sw.bhTotal)}">${pct(sw.bhTotal, 0)}</div><div class="s">연환산 ${pct(sw.bhCagr)}</div></div>
        <div class="stat"><div class="k">최대 낙폭 (스위치)</div><div class="v neg">${pct(sw.mdd)}</div><div class="s">보유 ${pct(sw.bhMdd)}</div></div>
        <div class="stat"><div class="k">시장에 있던 비율</div><div class="v">${pctP(sw.timeIn)}</div><div class="s">거래 ${sw.trades.length}회 · 승률 ${sw.winRate == null ? '—' : pctP(sw.winRate)}</div></div></div>
      <div class="chartbox" style="margin-top:10px"><canvas id="ch-sw"></canvas></div>
      <details><summary>거래 목록 (${sw.trades.length}건)</summary><div class="tablewrap"><table><thead><tr><th>진입</th><th>청산</th><th>보유일</th><th>수익률</th><th>거래 중 최대 낙폭</th></tr></thead><tbody>
      ${sw.trades.map(t => `<tr><td>${t.entry}</td><td>${t.exit}${t.open ? ' (보유 중)' : ''}</td><td>${t.days}</td><td>${pc(t.ret)}</td><td>${pc(t.mae)}</td></tr>`).join('')}</tbody></table></div></details>
      ${note('현금일 때 수익 0%, 세금·수수료·환전 비용·슬리피지는 반영하지 않아요. 거래 횟수가 적어서 몇 번의 큰 거래가 결과를 좌우해요. 여러 임계값을 바꿔 보며 "결과가 안정적인 구간"이 있는지도 보세요(조건을 하나만 고르면 과최적화예요).')}</div>`;
    root.innerHTML = h;
    $('#t-lag').value = String(u.lag);
    const readDates = () => { u.start = $('#t-start').value || u.start; u.end = $('#t-end').value || u.end; };
    $('#t-start').onchange = () => { readDates(); renderStrategy(); }; $('#t-end').onchange = () => { readDates(); renderStrategy(); };
    $('#t-full').onclick = () => { u.start = al.dates[0]; u.end = al.dates[al.n - 1]; renderStrategy(); };
    $('#t-go1').onclick = () => { readDates(); Object.assign(u, { amount: +$('#t-amt').value || 100, every: +$('#t-every').value || 5, thr: +$('#t-thr').value || 25, mult: +$('#t-mult').value || 2 }); renderStrategy(); };
    $('#t-go2').onclick = () => { readDates(); Object.assign(u, { entry: +$('#t-in').value, exit: +$('#t-out').value || 60, lag: +$('#t-lag').value }); renderStrategy(); };
    const L = sims[0][1].curve.map(c => c.date);
    drawLines('ch-dca', L, [
      { label: 'A 정액 평가금', data: sims[0][1].curve.map(c => c.value) }, { label: 'A 누적 투입', data: sims[0][1].curve.map(c => c.invested), dash: [4, 3], color: css('--c4') },
      { label: 'B 평가금', data: sims[1][1].curve.map(c => c.value) }, { label: 'C 평가금', data: sims[2][1].curve.map(c => c.value) }
    ]);
    drawLines('ch-sw', sw.curve.map(c => c.date), [{ label: '공탐 스위치', data: sw.curve.map(c => c.strat) }, { label: '그냥 보유', data: sw.curve.map(c => c.bh), color: css('--c4') }], { log: true });
  }

  /* ---------- 탭: 공탐 × MDD ---------- */
  function heatBg(x) {
    if (x == null) return '';
    const a = Math.min(0.55, Math.abs(x) * 0.9 + 0.05);
    return x >= 0 ? `background:rgba(10,138,74,${a})` : `background:rgba(207,43,43,${a})`;
  }
  function renderMdd() {
    const root = $('#tab-mdd'); const px = S.px[S.ticker];
    if (!px) { root.innerHTML = noPriceCard(); return; }
    const al = getAl();
    if (!al || al.n < 300) { root.innerHTML = '<div class="card empty">가격과 공탐이 겹치는 기간이 너무 짧아요.</div>'; return; }
    const u = Object.assign({ base: 'all', h: 60, range: '5Y', metric: 'calmar' }, S.ui.mdd || {}); S.ui.mdd = u;
    const win = u.base === 'all' ? null : u.base === '52' ? 252 : 60;
    const dd = E.ddSeries(al.px, win), n = al.n;
    const mx = E.maxDrawdown(al.dates, al.px);
    const r0 = E.corr(al.fg, dd);
    const med = (arr) => arr.length ? E.quantile(arr, .5) : null;
    const ddLow = med(dd.filter((_, i) => al.fg[i] < 25)), ddHigh = med(dd.filter((_, i) => al.fg[i] > 55));
    const baseTxt = { all: '전고점(전 기간)', '52': '52주 고점', '60': '최근 60거래일 고점' }[u.base];
    const rs = Math.abs(r0 || 0), strength = rs < 0.3 ? '약한' : rs < 0.6 ? '중간 정도의' : '강한';
    let h = `<div class="card"><h2>공탐과 낙폭(MDD)은 어떻게 엮여 있나</h2>
      ${note('<b>MDD</b>는 고점에서 저점까지 얼마나 빠졌는지(최대낙폭)예요. 공탐은 가격의 낙폭·모멘텀·변동성 등을 섞어 만든 지수예요. 어느 시점의 고점을 기준으로 낙폭을 재느냐에 따라 공탐과의 관계가 크게 달라져요(아래 버튼). 아래는 "얼마나 같이 움직이는지", "공탐이 낮을 때 이미 얼마나 빠져 있고 이후 더 빠지는지", "공탐으로 MDD를 줄일 수 있는지"를 차례로 봐요.')}
      <div class="controls"><span class="seg" id="mBase">${[['all', '전고점 기준'], ['52', '52주 고점 기준'], ['60', '60일 고점 기준']].map(([k, l]) => `<button data-k="${k}" class="${u.base === k ? 'on' : ''}">${l}</button>`).join('')}</span>
      <span class="seg" id="mH">${[20, 60, 120].map(x => `<button data-h="${x}" class="${u.h === x ? 'on' : ''}">이후 ${x}일</button>`).join('')}</span></div>
      <div class="grid">
        <div class="stat"><div class="k">${esc(S.ticker)} 최대낙폭(MDD)</div><div class="v neg">${pct(mx.mdd)}</div><div class="s">${mx.peakDate} 고점 → ${mx.troughDate} 저점 (${mx.fallDays}거래일)</div></div>
        <div class="stat"><div class="k">MDD 회복</div><div class="v">${mx.recoverDays == null ? '아직' : mx.recoverDays + '거래일'}</div><div class="s">${mx.recoverDate ? mx.recoverDate + ' 고점 회복' : '고점 미회복'}</div></div>
        <div class="stat"><div class="k">현재 낙폭 (${baseTxt})</div><div class="v ${cls(dd[n - 1])}">${pct(dd[n - 1])}</div><div class="s">공탐 ${num(al.fg[n - 1], 1)}</div></div>
        <div class="stat"><div class="k">공탐-낙폭 상관계수</div><div class="v">${num(r0, 2)}</div><div class="s">${strength} 양의 상관 (1에 가까울수록 같이 움직임)</div></div>
        <div class="stat"><div class="k">공탐 &lt;25 일 때 낙폭</div><div class="v ${cls(ddLow)}">${pct(ddLow, 0)}</div><div class="s">중앙값 · 공탐 &gt;55 일 때 ${pct(ddHigh, 0)}</div></div></div></div>`;
    h += `<div class="card"><div class="controls" style="justify-content:space-between"><h3 style="margin:0">낙폭(수중곡선) × 공탐 <span class="note">(붉은 음영 = 공탐 25 미만)</span></h3>
      <span class="seg" id="mR">${['3Y', '5Y', '10Y', '전체'].map(r => `<button data-r="${r}" class="${u.range === r ? 'on' : ''}">${r}</button>`).join('')}</span></div><div class="chartbox tall"><canvas id="ch-mdd"></canvas></div>
      ${note('파란 선이 낙폭(%)이에요. 0%는 고점 위, 아래로 갈수록 깊이 빠진 상태예요. 붉은 음영 구간에서 낙폭이 얼마나 깊었는지 비교해 보세요.')}</div>`;
    // 공탐 구간별
    const bd = E.bucketDd(al, u.h, win);
    h += `<div class="card"><h3>공탐 구간별: 이미 얼마나 빠져 있었고, 이후 얼마나 더 빠졌나</h3><div class="tablewrap"><table><thead><tr><th class="l">공탐 구간</th><th>일수</th><th>현재 낙폭 중앙값</th><th>낙폭 -50% 이하 비율</th><th>이후 ${u.h}일 추가 하락(MAE) 중앙값</th><th>추가 하락 최악</th><th>이후 ${u.h}일 수익 중앙값</th><th>플러스 비율</th></tr></thead><tbody>
      ${bd.map(r => `<tr><td class="l">${esc(r.label)}</td><td>${r.days}</td><td>${pc(r.ddMedian, 0)}</td><td>${r.deep50 == null ? '—' : pctP(r.deep50)}</td><td>${r.fwd ? pc(r.fwd.maeMedian) : '—'}</td><td>${r.fwd ? pc(r.fwd.maeWorst, 0) : '—'}</td><td>${r.fwd ? pc(r.fwd.median) : '—'}</td><td>${r.fwd ? pctP(r.fwd.win) : '—'}</td></tr>`).join('')}
      </tbody></table></div>${note('<b>추가 하락(MAE)</b>은 그날 샀을 때 이후 ' + u.h + '거래일 안에 한 번이라도 찍은 최저 손실이에요. 공탐이 낮을수록 수익 중앙값이 좋아져도 추가 하락 폭이 함께 크면, "싸 보이지만 더 빠질 수 있는" 구간이라는 뜻이에요.')}</div>`;
    // 히트맵
    const ddBands = [[-0.2, 1, '0 ~ -20%'], [-0.4, -0.2, '-20 ~ -40%'], [-0.6, -0.4, '-40 ~ -60%'], [-1.01, -0.6, '-60% 미만']];
    const mt = E.matrixStudy(al, ddBands, u.h, win);
    const flat = []; mt.forEach(r => r.cells.forEach(c => { if (c.n >= 30 && c.median != null) flat.push(c); }));
    const bestC = flat.length ? flat.reduce((a, b) => (b.median > a.median ? b : a)) : null;
    h += `<div class="card"><h3>공탐 × 낙폭 구간별 이후 ${u.h}일 수익 (중앙값)</h3><div class="tablewrap"><table class="heat"><thead><tr><th class="l">공탐 ↓ / 낙폭 →</th>${ddBands.map(b => `<th>${b[2]}</th>`).join('')}</tr></thead><tbody>
      ${mt.map(r => `<tr><td class="l">${esc(r.label)}</td>${r.cells.map(c => c.n === 0 ? '<td class="mut">—</td>' : `<td class="${c.n < 30 ? 'thin' : ''} ${bestC && c === bestC ? 'best' : ''}" style="${heatBg(c.median)}">${pct(c.median, 0)}<small>n=${c.n} · 추가하락 ${pct(c.maeMedian, 0)}</small></td>`).join('')}</tr>`).join('')}
      </tbody></table></div>
      ${note('색이 진할수록 수익(초록)·손실(빨강)이 커요. 흐린 칸은 표본이 30개 미만이라 믿기 어려워요. 굵은 테두리는 표본 30개 이상 중 수익 중앙값이 가장 높은 칸이에요. 같은 사건의 연속된 날이 여러 번 들어가므로 실제 독립 표본은 훨씬 적어요.')}</div>`;
    // 선후관계
    const lags = []; for (let k = -60; k <= 60; k += 5) lags.push(k);
    const cc = E.crossCorr(al.fg, dd, lags).filter(x => x.r != null);
    const bestL = cc.reduce((a, b) => (b.r > a.r ? b : a));
    const leadTxt = bestL.lag === 0 ? '공탐과 낙폭이 동시에 움직이는 쪽이 가장 강해요.' : bestL.lag > 0 ? `공탐이 먼저 움직이고 낙폭이 약 ${bestL.lag}거래일 뒤따르는 쪽에 가까워요.` : `낙폭이 먼저 움직이고 공탐이 약 ${-bestL.lag}거래일 뒤따르는 쪽에 가까워요.`;
    const weakTxt = bestL.r < 0.3 ? ' 다만 상관 자체가 약해서(' + num(bestL.r, 2) + ') 선후를 단정하기 어려워요.' : '';
    h += `<div class="card"><h3>누가 먼저 움직이나 (시차 상관)</h3><div class="chartbox"><canvas id="ch-lag"></canvas></div>
      <div class="takeaway">상관이 가장 큰 시차는 <b>${bestL.lag}거래일</b> (r=${num(bestL.r, 2)}). ${leadTxt}${weakTxt}</div>
      ${note('막대는 "공탐(오늘)과 낙폭(오늘+시차)"의 상관이에요. 시차가 +이면 낙폭이 공탐 뒤에 오는지, −이면 낙폭이 공탐 앞에 오는지를 봐요. 두 시계열 모두 느리게 변해서 상관이 부풀려질 수 있으니 방향 감각 정도로만 보세요.')}</div>`;
    // 극단적 공포 에피소드: 시작 시점 낙폭과 이후 추가 낙폭
    const eps = E.findEpisodes(S.fg, { thr: 25, minLen: 5, gap: 0 }).map(ep => E.episodeStats(px, ep, [60])).filter(e => e.hasPx);
    if (eps.length >= 5) {
      const m = f => med(eps.map(f).filter(x => x != null));
      h += `<div class="card"><h3>극단적 공포(25 미만, 5일 이상) ${eps.length}번: 시작할 때 이미 얼마나 빠져 있었나</h3><div class="grid">
        <div class="stat"><div class="k">시작 시점 52주 고점 대비</div><div class="v neg">${pct(m(e => e.ddAtStart), 0)}</div><div class="s">중앙값</div></div>
        <div class="stat"><div class="k">시작일에 샀다면 구간 중 최저점</div><div class="v neg">${pct(m(e => e.troughRet), 0)}</div><div class="s">중앙값 (250거래일 안)</div></div>
        <div class="stat"><div class="k">그 최저점까지</div><div class="v">${num(m(e => e.troughDays), 0)}거래일</div><div class="s">중앙값</div></div>
        <div class="stat"><div class="k">시작+60일 수익</div><div class="v ${cls(m(e => e.fromStart[60]))}">${pct(m(e => e.fromStart[60]), 0)}</div><div class="s">플러스 ${pctP(eps.filter(e => e.fromStart[60] > 0).length / eps.filter(e => e.fromStart[60] != null).length)}</div></div></div>
        ${note('공탐이 25 아래로 내려왔다고 바닥이 아니에요. 시작 시점에 이미 상당히 빠져 있고, 그 뒤에도 최저점까지 더 빠지는 게 보통이었는지 이 숫자로 확인하세요.')}</div>`;
    }
    // 스위치 격자
    const entries = [5, 10, 15, 20, 25], exits = [45, 55, 60, 75];
    const gr = E.switchGrid(al, entries, exits, { lag: 2 });
    const val = r => u.metric === 'cagr' ? r.cagr : u.metric === 'mdd' ? r.mdd : r.calmar;
    const fmt = x => x == null ? '—' : u.metric === 'calmar' ? x.toFixed(2) : pct(x, 0);
    const key = (r) => u.metric === 'mdd' ? r.mdd : (val(r) == null ? -Infinity : val(r));
    const bestG = gr.rows.reduce((a, b) => (key(b) > key(a) ? b : a));
    const bhv = u.metric === 'cagr' ? gr.bh.cagr : u.metric === 'mdd' ? gr.bh.mdd : gr.bh.calmar;
    const bestBetterMdd = gr.rows.filter(r => r.mdd > gr.bh.mdd).length;
    const betterCalmar = gr.rows.filter(r => r.calmar != null && gr.bh.calmar != null && r.calmar > gr.bh.calmar).length;
    h += `<div class="card"><h2>공탐 스위치로 MDD를 줄일 수 있나</h2>
      ${note('공탐이 <b>진입 값 이하</b>로 내려오면 사고, <b>청산 값 이상</b>으로 올라오면 파는 전략을 모든 조합으로 돌려요(체결은 신호 다음 거래일 종가, 현금 수익 0%, 비용 없음). <b>칼마</b>는 연환산수익÷|MDD|로, 같은 위험당 수익이 높을수록 좋아요.')}
      <div class="controls"><span class="seg" id="mMetric">${[['calmar', '칼마'], ['cagr', '연환산 수익'], ['mdd', 'MDD']].map(([k, l]) => `<button data-k="${k}" class="${u.metric === k ? 'on' : ''}">${l}</button>`).join('')}</span></div>
      <div class="tablewrap"><table class="heat grid2"><thead><tr><th class="l">진입(공탐 ≤) ↓ / 청산(공탐 ≥) →</th>${exits.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>
      ${entries.map(en => `<tr><td class="l">${en}</td>${exits.map(ex => { const r = gr.rows.find(x => x.entry === en && x.exit === ex); return r ? `<td class="${r === bestG ? 'best' : ''}">${fmt(val(r))}<small>${pctP(r.timeIn)} 투자 · ${r.trades}회</small></td>` : '<td class="mut">—</td>'; }).join('')}</tr>`).join('')}
      <tr><td class="l"><b>그냥 보유</b></td><td colspan="${exits.length}" style="text-align:left"><b>${fmt(bhv)}</b> <span class="mut">(연환산 ${pct(gr.bh.cagr, 0)} · MDD ${pct(gr.bh.mdd, 0)})</span></td></tr></tbody></table></div>
      <div class="takeaway">전 조합 ${gr.rows.length}개 중 <b>${bestBetterMdd}개</b>가 그냥 보유보다 MDD가 얕고, <b>${betterCalmar}개</b>만 칼마(위험당 수익)에서도 보유를 앞서요. 굵은 테두리 최선 조합(진입 ${bestG.entry} · 청산 ${bestG.exit})은 연환산 ${pct(bestG.cagr, 0)}, MDD ${pct(bestG.mdd, 0)}이에요 (보유: ${pct(gr.bh.cagr, 0)} / ${pct(gr.bh.mdd, 0)}). 
      최선 조합은 사후에 고른 값이라 <b>과최적화</b> 가능성이 커요. 칸들 사이에서 결과가 비슷하게 좋은지(안정적인지)를 보세요.</div></div>`;
    root.innerHTML = h;
    $$('#mBase button').forEach(b => b.onclick = () => { u.base = b.dataset.k; renderMdd(); });
    $$('#mH button').forEach(b => b.onclick = () => { u.h = +b.dataset.h; renderMdd(); });
    $$('#mR button').forEach(b => b.onclick = () => { u.range = b.dataset.r; renderMdd(); });
    $$('#mMetric button').forEach(b => b.onclick = () => { u.metric = b.dataset.k; renderMdd(); });
    const keep = { '3Y': 756, '5Y': 1260, '10Y': 2520, '전체': n }[u.range], s0 = Math.max(0, n - keep);
    drawPriceFg('ch-mdd', { dates: al.dates.slice(s0), close: dd.slice(s0).map(x => x * 100), fg: al.fg.slice(s0), thr: 25, log: false, label: '낙폭(%)' });
    mkChart('ch-lag', {
      type: 'bar', data: { labels: cc.map(x => (x.lag > 0 ? '+' : '') + x.lag), datasets: [{ label: '상관계수', data: cc.map(x => x.r), backgroundColor: cc.map(x => x.lag === bestL.lag ? css('--accent') : css('--c4')), borderWidth: 0 }] },
      options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { title: { display: true, text: '시차(거래일): + 는 낙폭이 공탐보다 늦게' }, ticks: { maxTicksLimit: 13 }, grid: { display: false } }, y: { suggestedMin: 0, suggestedMax: 1 } } }
    });
  }

  /* ---------- 탭: 데이터 ---------- */
  function renderData() {
    const root = $('#tab-data');
    const row = (name, s, src) => s ? `<tr><td>${esc(name)}</td><td>${s.dates[0]}</td><td>${s.dates[s.dates.length - 1]}</td><td>${s.dates.length.toLocaleString('ko-KR')}</td><td>${esc(src || '')}</td></tr>` : `<tr><td>${esc(name)}</td><td colspan="4" class="mut">데이터 없음</td></tr>`;
    let h = `<div class="card"><h2>데이터 현황</h2><div class="tablewrap"><table><thead><tr><th>시리즈</th><th>시작</th><th>마지막</th><th>행 수</th><th>출처</th></tr></thead><tbody>
      ${row('공포탐욕지수', S.fg, '저장소')}${S.tickers.map(t => row(t, S.px[t], S.src[t])).join('')}</tbody></table></div>
      ${S.manifest && S.manifest.updated ? note('마지막 자동 갱신: ' + esc(S.manifest.updated)) : note('아직 자동 갱신 기록이 없어요. 아래 방법으로 가격을 채워 주세요.')}</div>`;
    h += `<div class="card"><h2>가격 CSV 직접 올리기</h2>
      ${note('Yahoo Finance의 Historical Data CSV(<code>Date, Open, High, Low, Close, Adj Close, Volume</code>)나 <code>Date,Close</code> 두 열짜리 파일을 쓸 수 있어요. <b>브라우저 안에만 저장</b>되고 서버로 전송되지 않아요. <b>Adj Close</b>가 있으면 그걸 써요.')}
      <div class="controls"><label>종목<select id="u-t">${S.tickers.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
      <label>파일<input type="file" id="u-f" accept=".csv,text/csv"></label>
      <label>새 종목 추가<input type="text" id="u-new" placeholder="예: QLD" maxlength="8" style="width:90px"></label></div>
      <p id="u-msg" class="note"></p>
      <div class="controls"><button class="btn ghost" id="u-reset">업로드 데이터 지우기 (${esc(S.ticker)})</button></div></div>`;
    h += `<div class="card"><h2>저장소 데이터 갱신 방법</h2>
      <ol class="note"><li>GitHub Actions의 <b>Update data</b> 워크플로가 평일마다 미국장 마감 뒤 공탐·가격을 갱신해 커밋해요.</li>
      <li>직접 하려면 <code>pip install -r scripts/requirements.txt && python scripts/update_data.py</code></li>
      <li>종목을 늘리려면 <code>site/data/manifest.json</code> 의 <code>tickers</code> 와 <code>scripts/update_data.py</code> 의 <code>TICKERS</code> 에 추가하세요.</li>
      <li>구간 해설은 <code>site/data/events.json</code> 에서 고쳐 쓸 수 있어요.</li></ol></div>`;
    root.innerHTML = h;
    const msg = t => { $('#u-msg').textContent = t; };
    $('#u-f').onchange = async ev => {
      const f = ev.target.files[0]; if (!f) return;
      let t = ($('#u-new').value || '').trim().toUpperCase() || $('#u-t').value;
      try {
        const ser = E.parseSeries(await f.text(), 'price');
        if (ser.dates.length < 30) throw new Error('유효한 행이 너무 적어요');
        if (!S.tickers.includes(t)) S.tickers.push(t);
        S.px[t] = ser; S.src[t] = '업로드';
        const ok = store.set('fgl_px_' + t, JSON.stringify(ser));
        S.ticker = t; store.set('fgl_ticker', t); S.alCache = null; S.ui = {};
        buildTickerSelect(); renderData();
        $('#u-msg').textContent = `${t}: ${ser.dates.length}행 (${ser.dates[0]} ~ ${ser.dates[ser.dates.length - 1]}) 불러왔어요.` + (ok ? '' : ' (저장 공간 부족으로 새로고침하면 사라져요)');
      } catch (e) { msg('불러오지 못했어요: ' + e.message); }
    };
    $('#u-reset').onclick = () => { store.del('fgl_px_' + S.ticker); location.reload(); };
  }

  /* ---------- 라우팅 ---------- */
  function render() {
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
    $$('main > section').forEach(s => { s.hidden = s.id !== 'tab-' + S.tab; });
    staleBanner();
    ({ today: renderToday, episodes: renderEpisodes, mdd: renderMdd, signal: renderSignal, compare: renderCompare, strategy: renderStrategy, data: renderData }[S.tab])();
  }

  init();
})();
