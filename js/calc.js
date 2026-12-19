/**
 * 계산 — 저장소와 상관없이 state만 받아 숫자를 만듭니다(순수 함수).
 */
(function () {
  const DAY = 86400000;
  const ymd = s => { const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const days = (a, b) => Math.round((b - a) / DAY);
  const r2 = n => Math.round(n * 100) / 100;

  /** 한 항목(데이터 GB 또는 음성 초)의 소진 예측 */
  function forecast(used, remain, total, elapsed, daysLeft, endDate) {
    const avg = elapsed > 0 ? used / elapsed : 0;
    const out = {
      avg, pct: total > 0 ? Math.min(100, Math.round(used / total * 1000) / 10) : null,
      projected: used + avg * daysLeft,
      dailyBudget: daysLeft > 0 ? remain / daysLeft : remain
    };
    if (remain <= 0) out.exhaust = { status: 'done', label: '모두 사용' };
    else if (avg <= 0) out.exhaust = { status: 'ok', label: '사용 없음', daysToZero: Infinity };
    else {
      const d = remain / avg; // 남은 양 ÷ 하루 평균
      const at = new Date(endDate.getTime() + Math.floor(d) * DAY);
      out.exhaust = d <= daysLeft
        ? { status: 'soon', date: fmt(at), daysToZero: d, label: (at.getMonth() + 1) + '월 ' + at.getDate() + '일' }
        : { status: 'ok', date: fmt(at), daysToZero: d, label: '이번 달은 충분' };
    }
    return out;
  }

  function summarize(state, today) {
    const checks = state.checks || [];
    const latest = checks[checks.length - 1] || null;
    const res = { latest, contract: null, period: null, data: [], voice: [], trend: null };

    const cd = ymd(state.profile.contractDate);
    if (cd) res.contract = { daysSince: days(cd, today || new Date()) + 1 };
    if (!latest) return res;

    const start = ymd(latest.period.start), end = ymd(latest.period.end);
    const monthEnd = new Date(end.getFullYear(), end.getMonth() + 1, 0);
    const elapsed = days(start, end) + 1;          // 12/01~12/19 → 19일
    const daysLeft = days(end, monthEnd);           // 12/20~12/31 → 12일
    res.period = { start: latest.period.start, end: latest.period.end, monthEnd: fmt(monthEnd), elapsed, daysLeft,
      daysInMonth: monthEnd.getDate() };

    res.data = latest.data.map(d => Object.assign({ name: d.name, total: d.totalGB, used: d.usedGB, remain: d.remainingGB },
      forecast(d.usedGB, d.remainingGB, d.totalGB, elapsed, daysLeft, end)));
    res.voice = latest.voice.map(v => Object.assign({ name: v.name, total: v.totalMinutes * 60, used: v.usedSeconds, remain: v.remainingSeconds },
      forecast(v.usedSeconds, v.remainingSeconds, v.totalMinutes * 60, elapsed, daysLeft, end)));

    // 같은 달(같은 기간 시작일) 조회값으로 누적 사용 추이
    const same = checks.filter(c => c.period.start === latest.period.start);
    const names = latest.data.map(d => d.name);
    res.trend = {
      start: latest.period.start, daysInMonth: monthEnd.getDate(),
      series: names.map(n => ({
        name: n,
        total: (latest.data.find(d => d.name === n) || {}).totalGB || 0,
        points: same.map(c => { const d = c.data.find(x => x.name === n); return d ? { day: ymd(c.period.end).getDate(), date: c.period.end, used: d.usedGB, remain: d.remainingGB } : null; }).filter(Boolean)
      }))
    };

    // 달마다 마지막 조회값 (월별 비교)
    const byMonth = {};
    checks.forEach(c => { byMonth[c.period.start.slice(0, 7)] = c; });
    res.months = Object.keys(byMonth).sort().map(m => ({ month: m, data: byMonth[m].data }));
    return res;
  }

  /* ---------- 붙여넣은 글자에서 값 찾기 ---------- */

  const toGB = (n, unit) => /^M/i.test(unit) ? n / 1024 : n;
  const num = s => parseFloat(String(s).replace(/,/g, ''));

  /** "2분 50초", "170초", "297분" → 초 */
  function parseDuration(s) {
    s = String(s || '').trim();
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(num(s));
    const h = s.match(/(\d+)\s*시간/), m = s.match(/(\d+)\s*분/), sec = s.match(/(\d+)\s*초/);
    if (!h && !m && !sec) return null;
    return (h ? +h[1] * 3600 : 0) + (m ? +m[1] * 60 : 0) + (sec ? +sec[1] : 0);
  }

  /**
   * T world 화면이나 조회 문자를 붙여넣으면 항목 이름을 기준으로 값을 찾습니다.
   * names: 찾을 항목 이름들 (예: ['기본 데이터', '통합공유 데이터', '영상·부가전화'])
   * 반환: { 항목이름: { total, used, remain, unit } }
   */
  function parseText(text, names) {
    const src = String(text || '').replace(/ /g, ' ');
    const keyOf = n => n.replace(/\s|데이터|·/g, '').slice(0, 4); // '기본 데이터'→'기본', '통합공유 데이터'→'통합공유', '영상·부가전화'→'영상부가'
    const hits = names.map(n => {
      const k = keyOf(n);
      const re = new RegExp(k.split('').join('[\\s·]*'));
      const m = re.exec(src);
      return { name: n, idx: m ? m.index : -1 };
    }).filter(h => h.idx >= 0).sort((a, b) => a.idx - b.idx);
    const out = {};
    hits.forEach((h, i) => {
      const seg = src.slice(h.idx, i + 1 < hits.length ? hits[i + 1].idx : src.length);
      const r = {};
      // GB/MB 값
      const reG = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(GB|MB|G|M)\b/gi;
      let m;
      while ((m = reG.exec(seg)) !== null) {
        const v = r2(toGB(num(m[1]), m[2]));
        const before = seg.slice(Math.max(0, m.index - 12), m.index);
        if (/잔여|남은|잔량/.test(before)) r.remain = r.remain ?? v;
        else if (/사용|소진/.test(before)) r.used = r.used ?? v;
        else if (r.total === undefined) r.total = v;        // 이름 바로 뒤의 첫 숫자는 보통 총 제공량
        else if (r.used === undefined) r.used = v; else if (r.remain === undefined) r.remain = v;
        r.unit = 'GB';
      }
      // 분·초 값
      const reT = /((?:\d+\s*시간\s*)?(?:\d+\s*분\s*)?(?:\d+\s*초)?)/g;
      const times = [];
      while ((m = reT.exec(seg)) !== null) { if (m[1].trim()) times.push({ v: parseDuration(m[1]), idx: m.index }); if (reT.lastIndex === m.index) reT.lastIndex++; }
      if (!r.unit && times.length) {
        r.unit = 'sec';
        times.forEach(t => {
          const before = seg.slice(Math.max(0, t.idx - 12), t.idx);
          if (/잔여|남은|잔량/.test(before)) r.remain = r.remain ?? t.v;
          else if (/사용/.test(before)) r.used = r.used ?? t.v;
          else if (r.total === undefined) r.total = t.v;
          else if (r.used === undefined) r.used = t.v; else if (r.remain === undefined) r.remain = t.v;
        });
      }
      if (Object.keys(r).length > 1) out[h.name] = r;
    });
    return out;
  }

  /* ---------- 표시용 ---------- */
  const gb = n => (n === null || n === undefined || isNaN(n)) ? '–' : (n >= 100 ? (Math.round(n * 10) / 10) : r2(n)) + 'GB';
  function dur(sec) {
    if (sec === null || sec === undefined || isNaN(sec)) return '–';
    sec = Math.round(sec);
    const m = Math.floor(sec / 60), s = sec % 60;
    return m ? m + '분' + (s ? ' ' + s + '초' : '') : s + '초';
  }
  const won = n => Math.round(+n || 0).toLocaleString('ko-KR') + '원';

  window.Calc = { summarize, forecast, parseText, parseDuration, fmt, ymd, gb, dur, won, r2 };
})();
