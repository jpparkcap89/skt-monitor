/**
 * 화면 — store(저장)와 Calc(계산)만 사용합니다.
 */
(function () {
  const $ = s => document.querySelector(s);
  const { gb, dur, won } = Calc;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 항목 색: 검증된 2색(파랑·청록). 색은 항목 이름을 따라가고 순서가 바뀌어도 그대로입니다.
  const SERIES = ['#3b63f6', '#0f9d84'];
  const POOL_HINT = { '통합공유 데이터': '테더링(핫스팟)·데이터 함께쓰기·스마트기기에서 차감되는 별도 한도입니다. 휴대폰 자체 사용은 기본 데이터에서 빠집니다.' };
  const colorOf = (name, names) => SERIES[Math.max(0, names.indexOf(name)) % SERIES.length];

  const store = Store.createStore();
  let S = null; // state
  let tab = 'form';

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
  const todayStr = () => Calc.fmt(new Date());

  /* ---------- 불러오기·로그인 ---------- */

  async function load() {
    if (store.needsToken && store.needsToken()) return showLogin();
    $('#app').className = 'loading'; $('#app').textContent = '⏳ 데이터를 불러오고 있습니다';
    try { S = await store.load(); render(); }
    catch (e) { if (e.needToken) return showLogin(e.message); $('#app').className = 'loading'; $('#app').textContent = '⚠️ 불러오지 못했습니다: ' + e.message; }
  }

  function showLogin(msg) {
    $('#asof').textContent = '🔒 처음 한 번 접속 토큰을 입력해 주세요';
    $('#app').className = 'grid';
    $('#app').innerHTML = `<section class="card" style="max-width:460px;margin:0 auto">
      <div class="label">SIGN IN</div><h2>🔑 접속 토큰</h2>
      <p class="note" style="margin:0 0 12px">Apps Script 편집기에서 <strong>setup</strong>을 실행하면 메일로 받는 토큰입니다. 이 기기에만 저장됩니다.</p>
      ${msg ? '<p class="note bad" style="margin:0 0 12px">' + esc(msg) + '</p>' : ''}
      <label class="f">토큰<input id="tokenInput" type="password" autocomplete="current-password" placeholder="토큰 붙여넣기"></label>
      <button class="btn" data-act="token">🔓 들어가기</button></section>`;
  }

  async function act(fn, okMsg, btn) {
    if (btn) btn.disabled = true;
    try { S = await fn(); render(); if (okMsg) toast(okMsg); }
    catch (e) { if (e.needToken) showLogin(e.message); else toast('⚠️ ' + (e.message || e)); }
    finally { if (btn && document.body.contains(btn)) btn.disabled = false; }
  }

  /* ---------- 그리기 ---------- */

  function render() {
    const p = S.profile, sum = Calc.summarize(S, new Date()), L = sum.latest, per = sum.period;
    const names = L ? L.data.map(d => d.name) : [];
    const writable = S.meta.writable !== false;

    $('#eyebrow').textContent = '✨ ' + [p.carrier, p.plan, p.device].filter(Boolean).join(' · ');
    $('#asof').textContent = L ? `${L.checkedAt} 조회 기준 · 사용 기간 ${per.start.slice(5).replace('-', '/')}~${per.end.slice(5).replace('-', '/')} · 남은 ${per.daysLeft}일`
      : '아직 조회값이 없습니다. 아래에서 첫 조회값을 입력하세요.';

    $('#app').className = 'grid';
    $('#app').innerHTML = [
      dataCard(sum, names),
      contractCard(p, sum),
      voiceCard(sum),
      trendCard(sum, names),
      writable ? inputCard(L) : '',
      historyCard(S.checks, names, writable),
      billCard(S.bills, p, writable),
      settingsCard(p, writable)
    ].join('');
    bindTrend();
  }

  /* 데이터 카드: 항목별 사용/잔여 막대 + 소진 예측 */
  function dataCard(sum, names) {
    if (!sum.latest || !sum.data.length) return `<section class="card span8"><div class="label">DATA</div><h2>📶 데이터</h2><p class="empty">조회값을 입력하면 여기에 표시됩니다.</p></section>`;
    const per = sum.period;
    const elapsedPct = Math.round(per.elapsed / per.daysInMonth * 1000) / 10; // 기간이 얼마나 지났나
    const rows = sum.data.map(d => {
      const c = colorOf(d.name, names);
      const usedPct = d.total ? Math.min(100, d.used / d.total * 100) : 0;
      const projPct = d.total ? Math.min(100, d.projected / d.total * 100) : 0;
      const warn = d.exhaust.status !== 'ok';
      const pace = d.pct === null ? null : d.pct / Math.max(0.1, elapsedPct); // 1보다 크면 기간보다 빨리 쓰는 중
      const paceTxt = pace === null ? '' : pace > 1.05 ? `<span class="bad">기간보다 ${Math.round((pace - 1) * 100)}% 빠르게 사용 중</span>`
        : pace >= 0.95 ? '기간과 비슷한 속도' : `<span class="good">여유 있음 (기간의 ${Math.round(pace * 100)}% 속도)</span>`;
      return `<div class="pool">
        <div class="pool-head"><span class="sw" style="background:${c}"></span><strong>${esc(d.name)}</strong>
          <span class="muted">${gb(d.total)} 중</span><span class="pool-pct">${d.pct === null ? '–' : d.pct + '%'}</span></div>
        <div class="meter" role="img" aria-label="${esc(d.name)} ${gb(d.used)} 사용, ${gb(d.remain)} 남음">
          <i class="used" style="width:${usedPct}%;background:${c}" title="사용 ${gb(d.used)}"></i>
          <i class="proj" style="left:${projPct}%" title="월말 예상 ${gb(d.projected)}"></i>
          <i class="today" style="left:${elapsedPct}%" title="오늘(${per.end}) · 기간 ${elapsedPct}% 지남"><em>오늘</em></i>
        </div>
        <div class="row"><span><strong>${gb(d.used)}</strong> 사용</span><span><strong>${gb(d.remain)}</strong> 남음</span></div>
        <div class="pace">기간 <strong>${elapsedPct}%</strong> 지남 · 사용 <strong>${d.pct === null ? '–' : d.pct + '%'}</strong> → ${paceTxt}</div>
        ${POOL_HINT[d.name] ? `<div class="hint">${POOL_HINT[d.name]}</div>` : ''}
        <div class="minis">
          <div><span>하루 평균</span><b>${gb(d.avg)}</b></div>
          <div><span>월말 예상</span><b>${gb(d.projected)}</b></div>
          <div><span>⏳ 소진 예상</span><b class="${warn ? 'bad' : ''}">${esc(d.exhaust.label)}</b></div>
        </div>
      </div>`;
    }).join('');
    return `<section class="card span8">
      <div class="label">DATA · ${per.elapsed}일 사용 · 남은 ${per.daysLeft}일</div>
      <h2>📶 데이터</h2>
      ${rows}
      <p class="note">막대의 <strong>실선 ‘오늘’</strong>은 한 달 중 지난 기간(${per.elapsed}/${per.daysInMonth}일), <strong>점선</strong>은 지금 속도로 쓸 때 월말 예상 사용량입니다. 색 막대가 ‘오늘’ 선보다 짧으면 여유 있게 쓰고 있는 것입니다.
        소진 예상일 = 남은 양 ÷ 하루 평균(사용량 ÷ ${per.elapsed}일).</p>
    </section>`;
  }

  function contractCard(p, sum) {
    const row = (k, v) => v ? `<li><span class="muted">${k}</span><strong>${esc(v)}</strong></li>` : '';
    return `<section class="card span4">
      <div class="label">CONTRACT</div><h2>📄 계약 정보</h2>
      <ul class="list kv">
        ${row('통신사', p.carrier)}${row('요금제', p.plan)}
        ${row('계약일', p.contractDate ? p.contractDate + (sum.contract ? ' (' + sum.contract.daysSince + '일째)' : '') : '')}
        ${row('가입 유형', p.contractType)}${row('약정', p.commitment)}${row('단말', p.device)}
        ${row('문자', p.sms)}${row('월정액', p.monthlyFee ? won(p.monthlyFee) : '')}
      </ul>
    </section>`;
  }

  function voiceCard(sum) {
    if (!sum.voice.length) return '';
    return `<section class="card span4"><div class="label">VOICE</div><h2>📞 음성·영상</h2>
      ${sum.voice.map(v => `<div class="pool">
        <div class="pool-head"><strong>${esc(v.name)}</strong><span class="muted">${dur(v.total)} 중</span><span class="pool-pct">${v.pct}%</span></div>
        <div class="meter" role="img" aria-label="${esc(v.name)} ${dur(v.used)} 사용, ${dur(v.remain)} 남음"><i class="used" style="width:${Math.min(100, v.used / (v.total || 1) * 100)}%;background:${SERIES[0]}"></i></div>
        <div class="big" style="margin-top:6px">${dur(v.remain)}</div>
        <div class="muted" style="font-size:14px">남음 · ${dur(v.used)} 사용</div>
      </div>`).join('')}
      ${S.profile.sms ? `<div class="tile" style="margin-top:12px"><span>✉️ 문자</span><b style="font-size:15px">${esc(S.profile.sms)}</b></div>` : ''}
    </section>`;
  }

  /* 이번 달 누적 사용 추이 (선 그래프, 항목별) */
  function trendCard(sum, names) {
    const t = sum.trend;
    if (!t || !t.series.length) return '';
    const W = 640, H = 230, P = { l: 44, r: 86, t: 14, b: 28 };
    const maxPts = Math.max(...t.series.flatMap(s => s.points.map(p => p.used)), 1);
    const yMax = niceMax(maxPts * 1.15);
    const x = d => P.l + (d - 1) / (t.daysInMonth - 1) * (W - P.l - P.r);
    const y = v => H - P.b - v / yMax * (H - P.t - P.b);
    const ticks = [0, yMax / 2, yMax];
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="trend" role="img" aria-label="이번 달 누적 데이터 사용 추이">`;
    ticks.forEach(v => { svg += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${P.l - 8}" y="${y(v) + 4}" class="ax" text-anchor="end">${fmtTick(v)}</text>`; });
    [1, 10, 20, t.daysInMonth].forEach(d => { svg += `<text x="${x(d)}" y="${H - 8}" class="ax" text-anchor="middle">${d}일</text>`; });
    // 오늘(마지막 조회일) 세로선
    const todayDay = sum.period ? Calc.ymd(sum.period.end).getDate() : null;
    if (todayDay) svg += `<line x1="${x(todayDay)}" x2="${x(todayDay)}" y1="${P.t}" y2="${H - P.b}" class="todayline"/><text x="${x(todayDay)}" y="${P.t + 2}" class="ax" text-anchor="middle" dy="-3">오늘</text>`;
    // 끝 라벨이 겹치지 않게 세로 위치 조정
    const ends = t.series.map(s => { const last = s.points[s.points.length - 1]; return { s, last, ly: last ? y(last.used) : 0 }; }).filter(e => e.last).sort((a, b) => a.ly - b.ly);
    for (let i = 1; i < ends.length; i++) if (ends[i].ly - ends[i - 1].ly < 16) ends[i].ly = ends[i - 1].ly + 16;
    t.series.forEach(s => {
      const c = colorOf(s.name, names);
      if (s.points.length > 1) svg += `<polyline points="${s.points.map(p => x(p.day) + ',' + y(p.used)).join(' ')}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      s.points.forEach(p => {
        const tip = `${s.name} · ${p.date}\n사용 ${gb(p.used)} · 남음 ${gb(p.remain)}`;
        svg += `<g class="pt" data-tip="${esc(tip)}"><circle cx="${x(p.day)}" cy="${y(p.used)}" r="12" fill="transparent"/><circle cx="${x(p.day)}" cy="${y(p.used)}" r="4.5" fill="${c}" stroke="#fff" stroke-width="2"/></g>`;
      });
    });
    ends.forEach(e => { svg += `<text x="${x(e.last.day) + 10}" y="${e.ly + 4}" class="endlab">${esc(shortName(e.s.name))} ${gb(e.last.used)}</text>`; });
    svg += `</svg>`;
    const legend = t.series.map(s => `<span><i class="sw" style="background:${colorOf(s.name, names)}"></i>${esc(s.name)}</span>`).join('');
    const table = `<table class="tbl"><thead><tr><th>조회일</th>${t.series.map(s => `<th>${esc(s.name)} 사용</th>`).join('')}</tr></thead><tbody>${
      [...new Set(t.series.flatMap(s => s.points.map(p => p.date)))].sort().map(dt => `<tr><td>${dt}</td>${t.series.map(s => { const p = s.points.find(q => q.date === dt); return `<td>${p ? gb(p.used) : '–'}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
    const single = t.series.every(s => s.points.length < 2);
    return `<section class="card span8"><div class="label">TREND · ${t.start.slice(0, 7)}</div><h2>📈 이번 달 누적 사용량</h2>
      <div class="legend">${legend}</div>
      <div class="trend-wrap">${svg}<div class="tip" id="tip"></div></div>
      ${single ? '<p class="note">조회값을 더 입력하면 선으로 이어져 추이가 보입니다.</p>' : ''}
      <details class="tbl-wrap"><summary>표로 보기</summary>${table}</details>
    </section>`;
  }
  const niceMax = v => { const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  const fmtTick = v => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + 'GB';
  const shortName = n => n.replace(/\s*데이터$/, '');

  function bindTrend() {
    const wrap = document.querySelector('.trend-wrap'); if (!wrap) return;
    const tip = $('#tip');
    wrap.querySelectorAll('.pt').forEach(g => {
      const show = () => { const r = g.getBoundingClientRect(), w = wrap.getBoundingClientRect();
        tip.textContent = g.dataset.tip; tip.style.left = (r.left - w.left + r.width / 2) + 'px'; tip.style.top = (r.top - w.top) + 'px'; tip.classList.add('on'); };
      g.addEventListener('mouseenter', show); g.addEventListener('click', show);
      g.addEventListener('mouseleave', () => tip.classList.remove('on'));
    });
  }

  /* 새 조회값 입력 */
  function inputCard(L) {
    const data = L ? L.data : [{ name: '기본 데이터', totalGB: '' }];
    const voice = L ? L.voice : [];
    const t = todayStr();
    return `<section class="card span4" id="inputCard"><div class="label">NEW CHECK</div><h2>📝 새 조회값 입력</h2>
      <div class="tabs"><button class="${tab === 'form' ? 'on' : ''}" data-act="tab" data-v="form">직접 입력</button><button class="${tab === 'paste' ? 'on' : ''}" data-act="tab" data-v="paste">붙여넣기</button></div>
      <div id="pasteBox" style="display:${tab === 'paste' ? 'block' : 'none'}">
        <label class="f">T world 잔여량 화면이나 조회 문자 내용<textarea id="pasteText" placeholder="기본 데이터 110GB&#10;사용량 8.71GB 잔여량 101.3GB&#10;…"></textarea></label>
        <button class="btn sec" data-act="parse" style="margin-bottom:12px">🔍 값 찾아 채우기</button>
      </div>
      <div class="two">
        <label class="f">조회일<input id="c_at" type="date" value="${t}"></label>
        <label class="f">사용 기간 시작<input id="c_start" type="date" value="${t.slice(0, 8)}01"></label>
      </div>
      ${data.map((d, i) => `<fieldset class="fs"><legend>${esc(d.name)}</legend>
        <div class="three">
          <label class="f">총량(GB)<input id="d_total_${i}" type="number" step="any" inputmode="decimal" value="${esc(d.totalGB)}"></label>
          <label class="f">사용(GB)<input id="d_used_${i}" type="number" step="any" inputmode="decimal"></label>
          <label class="f">잔여(GB)<input id="d_remain_${i}" type="number" step="any" inputmode="decimal"></label>
        </div><input type="hidden" id="d_name_${i}" value="${esc(d.name)}"></fieldset>`).join('')}
      ${voice.map((v, i) => `<fieldset class="fs"><legend>${esc(v.name)}</legend>
        <div class="three">
          <label class="f">총량(분)<input id="v_total_${i}" type="number" inputmode="numeric" value="${esc(v.totalMinutes)}"></label>
          <label class="f">사용<input id="v_used_${i}" placeholder="2분 50초"></label>
          <label class="f">잔여<input id="v_remain_${i}" placeholder="297분 10초"></label>
        </div><input type="hidden" id="v_name_${i}" value="${esc(v.name)}"></fieldset>`).join('')}
      <button class="btn" data-act="addCheck">💾 조회값 기록</button>
      <p class="note">사용이나 잔여 중 <strong>하나만</strong> 넣어도 총량으로 나머지를 계산합니다. 같은 조회일을 다시 넣으면 바꿔 씁니다.</p>
    </section>`;
  }

  function collectCheck() {
    const L = S.checks[S.checks.length - 1];
    const nData = L ? L.data.length : 1, nVoice = L ? L.voice.length : 0;
    const val = id => { const el = $('#' + id); return el && el.value.trim() !== '' ? el.value.trim() : null; };
    const data = [], voice = [];
    for (let i = 0; i < nData; i++) {
      const total = +val('d_total_' + i) || 0; let used = val('d_used_' + i), remain = val('d_remain_' + i);
      if (used === null && remain === null) continue;
      used = used !== null ? +used : Calc.r2(total - +remain);
      remain = remain !== null ? +remain : Calc.r2(total - used);
      data.push({ name: val('d_name_' + i), totalGB: total, usedGB: used, remainingGB: remain });
    }
    for (let i = 0; i < nVoice; i++) {
      const totalMin = +val('v_total_' + i) || 0;
      let used = Calc.parseDuration(val('v_used_' + i)), remain = Calc.parseDuration(val('v_remain_' + i));
      if (used === null && remain === null) continue;
      if (used === null) used = totalMin * 60 - remain;
      if (remain === null) remain = totalMin * 60 - used;
      voice.push({ name: val('v_name_' + i), totalMinutes: totalMin, usedSeconds: used, remainingSeconds: remain });
    }
    if (!data.length && !voice.length) throw new Error('데이터나 음성 값을 하나 이상 넣어 주세요.');
    const at = val('c_at') || todayStr();
    return { checkedAt: at, period: { start: val('c_start') || at.slice(0, 8) + '01', end: at }, data, voice };
  }

  function fillFromPaste() {
    const L = S.checks[S.checks.length - 1]; if (!L) return toast('먼저 직접 입력으로 첫 조회값을 넣어 주세요');
    const found = Calc.parseText($('#pasteText').value, L.data.map(d => d.name).concat(L.voice.map(v => v.name)));
    let n = 0;
    L.data.forEach((d, i) => { const f = found[d.name]; if (!f || f.unit !== 'GB') return;
      if (f.total) $('#d_total_' + i).value = f.total; if (f.used !== undefined) $('#d_used_' + i).value = f.used; if (f.remain !== undefined) $('#d_remain_' + i).value = f.remain; n++; });
    L.voice.forEach((v, i) => { const f = found[v.name]; if (!f || f.unit !== 'sec') return;
      if (f.total) $('#v_total_' + i).value = Math.round(f.total / 60); if (f.used !== undefined) $('#v_used_' + i).value = dur(f.used); if (f.remain !== undefined) $('#v_remain_' + i).value = dur(f.remain); n++; });
    toast(n ? `✅ ${n}개 항목을 채웠습니다. 확인 후 기록하세요` : '항목 이름(기본·통합공유·영상)과 숫자를 찾지 못했습니다');
  }

  function historyCard(checks, names, writable) {
    const rows = checks.slice().reverse().slice(0, 12);
    return `<section class="card span8"><div class="label">LOG</div><h2>🕘 조회 기록</h2>
      ${rows.length ? `<ul class="list">${rows.map(c => `<li><span><strong>${c.checkedAt}</strong>
        <span class="muted" style="font-size:13px">${c.data.map(d => `${esc(shortName(d.name))} ${gb(d.usedGB)}`).join(' · ')}${c.voice.map(v => ` · ${esc(shortName(v.name))} ${dur(v.usedSeconds)}`).join('')}</span></span>
        ${writable ? `<button class="x" title="삭제" data-act="delCheck" data-v="${c.checkedAt}">✕</button>` : ''}</li>`).join('')}</ul>`
        : '<p class="empty">아직 기록이 없습니다.</p>'}
    </section>`;
  }

  function billCard(bills, p, writable) {
    const maxB = Math.max(1, ...bills.map(b => b.amount));
    return `<section class="card span4"><div class="label">BILLS</div><h2>🧾 월별 청구액</h2>
      ${bills.length ? `<div class="chart">${bills.slice(-6).map(b => `<div class="c" title="${b.month} ${won(b.amount)}"><b>${(Math.round(b.amount / 100) / 10).toLocaleString()}천</b><i style="height:${Math.max(3, b.amount / maxB * 100)}%"></i>${+b.month.slice(5)}월</div>`).join('')}</div>
        <p class="note">최근 <strong>${won(bills[bills.length - 1].amount)}</strong> (${bills[bills.length - 1].month})${writable ? ` · <a href="#" data-act="delBill" data-v="${bills[bills.length - 1].month}">지우기</a>` : ''}</p>`
        : '<p class="empty">요금안내 문자가 오면 금액을 기록하세요.</p>'}
      ${writable ? `<div class="two" style="margin-top:10px">
        <label class="f">청구월<input id="b_month" type="month" value="${todayStr().slice(0, 7)}"></label>
        <label class="f">금액(원)<input id="b_amount" type="number" inputmode="numeric" placeholder="예) 50750"></label></div>
        <button class="btn sec" data-act="addBill">💾 청구액 기록</button>` : ''}
    </section>`;
  }

  function settingsCard(p, writable) {
    const f = (k, label, type, ph) => `<label class="f sf">${label}<input id="p_${k}" type="${type || 'text'}" value="${esc(p[k] == null ? '' : p[k])}" placeholder="${esc(ph || '')}" ${writable ? '' : 'disabled'}></label>`;
    const m = S.meta;
    const where = m.store === 'sheets' ? `Google Sheets${m.sheetUrl ? ` · <a href="${esc(m.sheetUrl)}" target="_blank" rel="noopener">시트 열기</a>` : ''} · <a href="#" data-act="logout">이 기기에서 로그아웃</a>`
      : m.store === 'json' ? `JSON 파일 (읽기 전용) · ${esc(m.url)}`
      : `이 브라우저에 저장 중 (처음 채운 파일: ${esc(m.seededFrom || '없음')}) · <a href="#" data-act="resetLocal">처음 데이터로 되돌리기</a>`;
    return `<section class="card"><details id="settingsBox">
      <summary><div class="label">SETTINGS</div><h2>⚙️ 계약 정보·설정</h2></summary>
      <div class="grid" style="gap:0 16px">
        ${f('carrier', '통신사')}${f('plan', '요금제')}${f('contractDate', '계약일', 'date')}
        ${f('contractType', '가입 유형', 'text', '번호이동, 자급제 eSIM')}${f('commitment', '약정', 'text', '무약정플랜')}${f('device', '단말')}
        ${f('sms', '문자', 'text', '기본제공')}${f('monthlyFee', '월정액(원)', 'number')}${f('alertUsagePct', '데이터 알림 기준(%)', 'number')}
      </div>
      ${writable ? `<div class="two"><button class="btn" data-act="saveProfile">💾 저장</button>
        ${m.store === 'sheets' ? `<button class="btn sec" data-act="trigger">${m.triggerOn ? '🔔 매일 알림 켜짐' : '🔕 매일 알림 켜기'}</button>` : `<button class="btn sec" data-act="export">⬇️ JSON 내보내기</button>`}</div>` : ''}
      <p class="note">저장 위치: ${where}${m.store === 'sheets' ? ' · <a href="#" data-act="export">JSON 내보내기</a>' : ''}</p>
    </details></section>`;
  }

  /* ---------- 이벤트 ---------- */

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act, v = el.dataset.v;
    if (el.tagName === 'A') e.preventDefault();
    if (a === 'token') { const t = $('#tokenInput').value.trim(); if (t) { store.setToken(t); load(); } }
    else if (a === 'tab') { tab = v; $('#pasteBox').style.display = v === 'paste' ? 'block' : 'none'; document.querySelectorAll('#inputCard .tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }
    else if (a === 'parse') fillFromPaste();
    else if (a === 'addCheck') { let c; try { c = collectCheck(); } catch (err) { return toast('⚠️ ' + err.message); } act(() => store.addCheck(c), '✅ 조회값을 기록했습니다', el); }
    else if (a === 'delCheck') { if (confirm(v + ' 조회값을 지울까요?')) act(() => store.deleteCheck(v), '지웠습니다', el); }
    else if (a === 'addBill') act(() => store.addBill({ month: $('#b_month').value, amount: $('#b_amount').value }), '🧾 청구액을 기록했습니다', el);
    else if (a === 'delBill') { if (confirm(v + ' 청구 기록을 지울까요?')) act(() => store.deleteBill(v), '지웠습니다'); }
    else if (a === 'saveProfile') {
      const keys = ['carrier', 'plan', 'contractDate', 'contractType', 'commitment', 'device', 'sms', 'monthlyFee', 'alertUsagePct'];
      const o = {}; keys.forEach(k => o[k] = $('#p_' + k).value.trim());
      act(() => store.saveProfile(o), '✅ 저장했습니다', el);
    }
    else if (a === 'trigger') act(() => store.setupTriggers(), '🔔 매일 오전 8시에 확인합니다', el);
    else if (a === 'logout') { if (confirm('이 기기에서 토큰을 지울까요?')) { store.clearToken(); showLogin(); } }
    else if (a === 'resetLocal') { if (confirm('이 브라우저에 저장한 기록을 지우고 처음 데이터로 되돌릴까요?')) act(() => store.reset(), '처음 데이터로 되돌렸습니다'); }
    else if (a === 'export') {
      const blob = new Blob([JSON.stringify(Store.toJson(S), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = 'skt-monitor-' + todayStr() + '.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });

  load();
})();
