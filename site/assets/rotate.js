(function () {
  'use strict';
  const E = window.FGEngine, R = window.RotEngine;
  const PAIRS = [['QLD', 'TQQQ', '나스닥100 (QLD → TQQQ)'], ['SSO', 'UPRO', 'S&P500 (SSO → UPRO)']];
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (x, d) => x == null || !isFinite(x) ? '—' : (x >= 0 ? '+' : '') + (x * 100).toFixed(d == null ? 1 : d) + '%';
  const pctP = x => x == null ? '—' : Math.round(x * 100) + '%';
  const cls = x => x == null ? 'mut' : x > 0 ? 'pos' : x < 0 ? 'neg' : '';
  const pc = (x, d) => `<span class="${cls(x)}">${pct(x, d)}</span>`;
  const won = x => x == null ? '—' : (Math.abs(x) >= 1e8 ? (x / 1e8).toFixed(2) + '억' : Math.round(x / 1e4).toLocaleString('ko-KR') + '만') + '원';
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const charts = {};
  const S = { log: true, px: {}, u: { pair: 0, init2: 1000, init3: 1000, ref: '3x', thr: 0, mode: 'fixed', amount: 50, pct: 5, prop: 50, fee: 0.07, rev: false, rthr: 0, ramount: 25, start: '', end: '', years: 3 } };

  async function load(t) { const r = await fetch('data/prices/' + t + '.csv', { cache: 'no-cache' }); if (!r.ok) throw new Error(t); return E.parseSeries(await r.text(), 'price'); }

  function mk(id, cfg) { if (charts[id]) charts[id].destroy(); Chart.defaults.color = css('--muted'); Chart.defaults.borderColor = css('--line'); charts[id] = new Chart(document.getElementById(id), cfg); }
  function lines(id, labels, sets, opt) {
    mk(id, { type: 'line', data: { labels, datasets: sets.map((s, i) => ({ label: s.label, data: s.data, borderColor: s.color || css('--c' + (i + 1)), borderWidth: s.w || 1.5, pointRadius: 0, borderDash: s.dash || [], fill: s.fill || false, backgroundColor: s.bg })) },
      options: { animation: false, responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } },
        scales: { x: { ticks: { maxTicksLimit: 7, callback(v) { return (labels[v] || '').slice(0, 7); } }, grid: { display: false } }, y: Object.assign({ type: opt && opt.log ? 'logarithmic' : 'linear' }, opt && opt.y || {}) } } });
  }

  function opts(u) {
    return { start: u.start, end: u.end, init2: u.init2 * 1e4, init3: u.init3 * 1e4, ref: u.ref, thr: +u.thr, mode: u.mode, amount: u.amount * 1e4, pct: +u.pct, prop: u.prop * 1e4, fee: +u.fee,
      reverse: u.rev ? { on: true, thr: +u.rthr, mode: 'fixed', amount: u.ramount * 1e4 } : null };
  }

  function render() {
    const u = S.u, [t2, t3] = PAIRS[u.pair], a = S.px[t2], b = S.px[t3];
    const root = $('#root');
    if (!a || !b) { root.innerHTML = `<div class="card"><h2>${t2}/${t3} 가격 데이터가 아직 없어요</h2><p class="note">GitHub Actions가 다음 갱신 때 받아와요(보통 몇 분 안).</p></div>`; return; }
    const d = R.alignPair(a, b);
    if (!u.start || u.start < d.dates[0]) u.start = d.dates[0];
    if (!u.end || u.end > d.dates[d.n - 1]) u.end = d.dates[d.n - 1];
    const o = opts(u), r = R.rotationSim(d, o), B = R.baselines(d, o);
    if (!r) { root.innerHTML = '<div class="card empty">기간이 너무 짧아요.</div>'; return; }
    const modeTxt = { fixed: `하락일마다 ${u.amount}만원씩`, pct: `하락일마다 남은 ${t2}의 ${u.pct}%씩`, prop: `하락 1%당 ${u.prop}만원씩` }[u.mode];
    const trig = (u.ref === '3x' ? t3 : t2) + (+u.thr > 0 ? ` 종가가 전일 대비 -${u.thr}% 이하` : ' 종가가 전일보다 낮은 날');
    let h = `<div class="card"><h2>조건</h2><div class="controls">
      <label>종목쌍<select id="pair">${PAIRS.map((p, i) => `<option value="${i}">${p[2]}</option>`).join('')}</select></label>
      <label>${t2} 시작금(만원)<input type="number" id="init2" value="${u.init2}" min="0" step="100"></label>
      <label>${t3} 시작금(만원)<input type="number" id="init3" value="${u.init3}" min="0" step="100"></label>
      <label>시작일<input type="date" id="start" value="${u.start}" min="${d.dates[0]}" max="${d.dates[d.n - 1]}"></label>
      <label>종료일<input type="date" id="end" value="${u.end}" min="${d.dates[0]}" max="${d.dates[d.n - 1]}"></label></div>
      <div class="controls">
      <label>하락 판단 기준<select id="ref"><option value="3x">${t3}(3배) 하락</option><option value="2x">${t2}(2배) 하락</option></select></label>
      <label>하락폭 기준(%)<input type="number" id="thr" value="${u.thr}" min="0" step="0.5" title="0이면 조금이라도 떨어진 모든 날"></label>
      <label>매도 방식<select id="mode"><option value="fixed">고정 금액</option><option value="pct">남은 2배의 %</option><option value="prop">하락폭 비례</option></select></label>
      <label data-m="fixed">1회 금액(만원)<input type="number" id="amount" value="${u.amount}" min="1"></label>
      <label data-m="pct">1회 비율(%)<input type="number" id="pct" value="${u.pct}" min="0.1" step="0.5"></label>
      <label data-m="prop">하락 1%당(만원)<input type="number" id="prop" value="${u.prop}" min="1"></label>
      <label>수수료(편도 %)<input type="number" id="fee" value="${u.fee}" min="0" step="0.01"></label></div>
      <div class="controls"><label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="rev" ${u.rev ? 'checked' : ''}> 상승일엔 반대로 3배→2배</label>
      <label data-r>상승폭 기준(%)<input type="number" id="rthr" value="${u.rthr}" min="0" step="0.5"></label>
      <label data-r>1회 금액(만원)<input type="number" id="ramount" value="${u.ramount}" min="1"></label>
      <button class="btn" id="go">백테스트</button></div>
      <p class="note">규칙: <b>${esc(trig)}</b>, ${esc(modeTxt)} ${t2}를 팔아 같은 날 종가에 ${t3}를 사요${u.rev ? `. 상승일(+${u.rthr}% 이상)에는 ${u.ramount}만원씩 반대로` : ''}. ${t2}가 바닥나면 이후엔 ${t3}만 들고 가요.</p></div>`;
    const rows = [['로테이션 전략', r], ['둘 다 그냥 보유', B.hold], [`${t2} 올인`, B.all2], [`${t3} 올인`, B.all3]];
    const best = rows.reduce((x, y) => (y[1].final > x[1].final ? y : x));
    h += `<div class="card"><h2>결과 · ${r.start} ~ ${r.end} (${(r.days / 252).toFixed(1)}년)</h2><div class="tablewrap"><table><thead><tr><th class="l">방식</th><th>최종 평가액</th><th>총수익</th><th>연환산</th><th>MDD</th><th>칼마</th></tr></thead><tbody>
      ${rows.map(([n, x]) => `<tr${x === best[1] ? ' class="sel"' : ''}><td class="l">${n}</td><td>${won(x.final)}</td><td>${pc(x.total, 0)}</td><td>${pc(x.cagr)}</td><td class="neg">${pct(x.mdd, 0)}</td><td>${x.mdd < 0 ? (x.cagr / -x.mdd).toFixed(2) : '—'}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="grid" style="margin-top:10px">
        <div class="stat"><div class="k">그냥 보유 대비</div><div class="v ${cls(r.final - B.hold.final)}">${won(r.final - B.hold.final)}</div><div class="s">${pct(r.final / B.hold.final - 1)}</div></div>
        <div class="stat"><div class="k">2→3 이동</div><div class="v">${r.swaps}회</div><div class="s">총 ${won(r.moved)}${r.back ? ` · 되돌림 ${r.back}회` : ''}</div></div>
        <div class="stat"><div class="k">${t2} 소진</div><div class="v" style="font-size:18px">${r.exhausted || '안 됨'}</div><div class="s">마지막 ${t3} 비중 ${pctP(r.w3)}</div></div>
        <div class="stat"><div class="k">수수료</div><div class="v" style="font-size:18px">${won(r.feesPaid)}</div><div class="s">편도 ${u.fee}%</div></div></div>
      <p class="note">칼마 = 연환산 ÷ |MDD|. 결국 3배 비중을 늘리는 전략이라 오르는 장에선 "그냥 보유"를 이기고, 3배가 크게 깨지는 장에선 지는 게 기본 구조예요. 그래서 아래 <b>시작일별 반복 검증</b>을 꼭 같이 보세요.</p></div>`;
    h += `<div class="card"><h3>평가액 추이</h3><div class="controls"><span class="seg" id="lg"><button class="${S.log ? 'on' : ''}">로그 스케일</button></span></div><div class="chartbox tall"><canvas id="c1"></canvas></div></div>
      <div class="card"><h3>${t3}(3배) 비중 변화</h3><div class="chartbox"><canvas id="c2"></canvas></div></div>`;
    h += `<div class="card"><h2>시작일별 반복 검증</h2><div class="controls"><label>보유 기간(년)<select id="years">${[1, 2, 3, 5].map(y => `<option ${y === +u.years ? 'selected' : ''}>${y}</option>`).join('')}</select></label><button class="btn ghost" id="roll">검증 실행</button></div><div id="rollBox"><p class="note">위 조건으로 ${d.dates[0].slice(0, 4)}년부터 매달 시작해 ${u.years}년씩 돌려서 "둘 다 그냥 보유"와 비교해요. 버튼을 누르세요.</p></div></div>`;
    const lg = r.log.slice(-300).reverse();
    h += `<div class="card"><details><summary>거래 내역 (${r.log.length}건${r.log.length > 300 ? ', 최근 300건' : ''})</summary><div class="tablewrap"><table><thead><tr><th>날짜</th><th>방향</th><th>기준 종목 등락</th><th>이동 금액</th></tr></thead><tbody>
      ${lg.map(x => `<tr><td>${x.date}</td><td>${x.dir === '2→3' ? t2 + '→' + t3 : t3 + '→' + t2}</td><td>${pc(x.r)}</td><td>${won(x.amount)}</td></tr>`).join('')}</tbody></table></div></details></div>`;
    root.innerHTML = h;
    $('#pair').value = u.pair; $('#ref').value = u.ref; $('#mode').value = u.mode;
    const sync = () => { $$('[data-m]').forEach(l => l.style.display = l.dataset.m === $('#mode').value ? '' : 'none'); $$('[data-r]').forEach(l => l.style.display = $('#rev').checked ? '' : 'none'); };
    sync(); $('#mode').onchange = sync; $('#rev').onchange = sync;
    const read = () => { ['init2', 'init3', 'thr', 'amount', 'pct', 'prop', 'fee', 'rthr', 'ramount'].forEach(k => u[k] = +$('#' + k).value || 0); u.ref = $('#ref').value; u.mode = $('#mode').value; u.rev = $('#rev').checked; u.start = $('#start').value; u.end = $('#end').value; u.years = +$('#years').value; };
    $('#go').onclick = () => { read(); render(); };
    $('#pair').onchange = () => { read(); u.pair = +$('#pair').value; u.start = ''; u.end = ''; render(); };
    $('#lg button').onclick = () => { S.log = !S.log; render(); };
    $('#roll').onclick = () => { read(); roll(d, u, t2, t3); };
    const L = r.curve.map(c => c.date);
    lines('c1', L, [{ label: '로테이션', data: r.curve.map(c => c.total), w: 2 }, { label: '둘 다 보유', data: B.hold.curve.map(c => c.total), color: css('--c4') },
      { label: t2 + ' 올인', data: B.all2.curve.map(c => c.total), dash: [4, 3], color: css('--c3') }, { label: t3 + ' 올인', data: B.all3.curve.map(c => c.total), dash: [4, 3], color: css('--c2') }], { log: S.log });
    lines('c2', L, [{ label: t3 + ' 비중', data: r.curve.map(c => c.total > 0 ? c.v3 / c.total * 100 : null), fill: true, bg: 'rgba(43,89,255,.12)' }], { y: { min: 0, max: 100 } });
  }

  function roll(d, u, t2, t3) {
    const box = $('#rollBox'); box.innerHTML = '<p class="note">계산 중…</p>';
    setTimeout(() => {
      const o = opts(u); delete o.start; delete o.end;
      const rt = R.rollingTest(d, o, u.years);
      if (!rt.n) { box.innerHTML = '<p class="note">기간이 부족해요.</p>'; return; }
      box.innerHTML = `<div class="grid">
        <div class="stat"><div class="k">"둘 다 보유"를 이긴 비율</div><div class="v">${pctP(rt.winVsHold)}</div><div class="s">${rt.n}개 시작월 중</div></div>
        <div class="stat"><div class="k">초과 성과 중앙값</div><div class="v ${cls(rt.median)}">${pct(rt.median)}</div><div class="s">하위10% ${pct(rt.p10)} · 상위10% ${pct(rt.p90)}</div></div>
        <div class="stat"><div class="k">최악 / 최고</div><div class="v" style="font-size:17px">${pc(rt.worst, 0)} / ${pc(rt.best, 0)}</div><div class="s">보유 대비</div></div>
        <div class="stat"><div class="k">MDD가 보유보다 얕았던 비율</div><div class="v">${pctP(rt.mddBetter)}</div><div class="s">${t3} 올인을 이긴 비율 ${pctP(rt.winVsAll3)}</div></div></div>
        <div class="chartbox" style="margin-top:10px"><canvas id="c3"></canvas></div>
        <p class="note">막대 하나가 "그 달에 시작해서 ${u.years}년 운용"한 결과예요. 0 위면 로테이션이 그냥 보유보다 나았던 거예요. 시작 시점 운에 따라 결과가 크게 갈리는지 보세요.</p>`;
      mk('c3', { type: 'bar', data: { labels: rt.rows.map(x => x.start.slice(0, 7)), datasets: [{ label: '보유 대비 초과 성과(%)', data: rt.rows.map(x => x.excess * 100), backgroundColor: rt.rows.map(x => x.excess >= 0 ? css('--pos') : css('--neg')), borderWidth: 0 }] },
        options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 8 }, grid: { display: false } } } } });
    }, 30);
  }

  (async () => {
    for (const p of PAIRS) for (const t of p.slice(0, 2)) { try { S.px[t] = await load(t); } catch (e) { S.px[t] = null; } }
    render();
  })();
})();
