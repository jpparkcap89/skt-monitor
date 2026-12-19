/**
 * 저장소 어댑터 — 화면은 이 인터페이스만 씁니다. 저장 위치를 바꿔도 화면 코드는 그대로입니다.
 *
 *   load()                 → state
 *   saveProfile(profile)   → state
 *   addCheck(check)        → state   (같은 조회일이면 바꿔 씀)
 *   deleteCheck(checkedAt) → state
 *   addBill({month, amount, source}) → state
 *   deleteBill(month)      → state
 *   setupTriggers()        → state   (Sheets만)
 *
 * state = { profile, checks: [{ checkedAt, period:{start,end}, data:[{name,totalGB,usedGB,remainingGB}],
 *           voice:[{name,totalMinutes,usedSeconds,remainingSeconds}] }], bills: [{month, amount}], meta }
 */
(function () {
  const PROFILE_KEYS = ['carrier', 'plan', 'contractDate', 'contractType', 'commitment', 'device', 'sms',
    'monthlyFee', 'alertUsagePct', 'alertEmail'];

  /** 사용자가 쓰는 JSON 형식(조회 한 건 또는 checks 배열)을 state로 바꿉니다. */
  function normalize(json) {
    json = json || {};
    const profile = { carrier: 'SKT', alertUsagePct: 80, alertEmail: true };
    PROFILE_KEYS.forEach(k => { if (json[k] !== undefined) profile[k] = json[k]; });
    if (json.profile) Object.assign(profile, json.profile);
    let checks = Array.isArray(json.checks) ? json.checks : (json.checkedAt ? [json] : []);
    checks = checks.map(c => ({
      checkedAt: c.checkedAt,
      period: { start: (c.period && c.period.start) || String(c.checkedAt).slice(0, 8) + '01',
                end: (c.period && c.period.end) || c.checkedAt },
      data: (c.data || []).map(d => ({ name: d.name, totalGB: +d.totalGB || 0, usedGB: +d.usedGB || 0, remainingGB: +d.remainingGB || 0 })),
      voice: (c.voice || []).map(v => ({ name: v.name, totalMinutes: +v.totalMinutes || 0, usedSeconds: +v.usedSeconds || 0, remainingSeconds: +v.remainingSeconds || 0 }))
    })).sort((a, b) => a.checkedAt < b.checkedAt ? -1 : 1);
    return { profile, checks, bills: (json.bills || []).slice().sort((a, b) => a.month < b.month ? -1 : 1), meta: {} };
  }

  /** state를 다시 사용자 JSON 형식으로 (내보내기·다른 저장소로 옮기기용) */
  function toJson(state) {
    const out = {};
    PROFILE_KEYS.forEach(k => { if (state.profile[k] !== undefined) out[k] = state.profile[k]; });
    out.checks = state.checks;
    out.bills = state.bills;
    return out;
  }

  async function fetchJson(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(url + ' 을(를) 읽지 못했습니다 (' + r.status + ')');
    return r.json();
  }

  /* ---------- 이 브라우저(localStorage) ---------- */
  function LocalStore(seedUrls) {
    const KEY = 'skt-monitor-state';
    let st = null;
    const save = () => { localStorage.setItem(KEY, JSON.stringify(toJson(st))); return view(); };
    const view = () => Object.assign({}, st, { meta: { store: 'local', writable: true, seededFrom: st.meta.seededFrom } });
    return {
      name: '이 브라우저',
      async load() {
        const raw = localStorage.getItem(KEY);
        if (raw) { st = normalize(JSON.parse(raw)); st.meta.seededFrom = 'localStorage'; return view(); }
        for (const u of seedUrls) {
          try { st = normalize(await fetchJson(u)); st.meta.seededFrom = u; return save(); } catch (e) { /* 다음 파일 */ }
        }
        st = normalize({}); st.meta.seededFrom = null; return save();
      },
      async saveProfile(p) { Object.assign(st.profile, p); return save(); },
      async addCheck(c) { const n = normalize({ checks: [c] }).checks[0];
        st.checks = st.checks.filter(x => x.checkedAt !== n.checkedAt).concat([n]).sort((a, b) => a.checkedAt < b.checkedAt ? -1 : 1); return save(); },
      async deleteCheck(at) { st.checks = st.checks.filter(x => x.checkedAt !== at); return save(); },
      async addBill(b) { st.bills = st.bills.filter(x => x.month !== b.month).concat([{ month: b.month, amount: +b.amount }]).sort((a, b2) => a.month < b2.month ? -1 : 1); return save(); },
      async deleteBill(m) { st.bills = st.bills.filter(x => x.month !== m); return save(); },
      async replaceAll(json) { st = normalize(json); st.meta.seededFrom = '가져온 JSON'; return save(); },
      async reset() { localStorage.removeItem(KEY); return this.load(); }
    };
  }

  /* ---------- JSON 파일 (읽기 전용) ---------- */
  function JsonStore(url) {
    const ro = () => { throw new Error('JSON 보기 모드에서는 저장할 수 없습니다.'); };
    return {
      name: 'JSON 파일',
      async load() { const st = normalize(await fetchJson(url)); st.meta = { store: 'json', writable: false, url }; return st; },
      saveProfile: ro, addCheck: ro, deleteCheck: ro, addBill: ro, deleteBill: ro
    };
  }

  /* ---------- Google Sheets (Apps Script 웹 앱) ---------- */
  function SheetsStore(apiUrl) {
    const TOKEN_KEY = 'skt-monitor-token';
    async function call(action, arg) {
      const res = await fetch(apiUrl, {
        method: 'POST', redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, token: localStorage.getItem(TOKEN_KEY) || '', arg: arg === undefined ? null : arg })
      });
      let j;
      try { j = await res.json(); } catch (e) { throw new Error('API 응답을 읽지 못했습니다. 웹 앱 배포의 접근 권한을 확인하세요.'); }
      if (!j.ok) {
        const err = new Error(j.error);
        if (/토큰/.test(j.error)) { localStorage.removeItem(TOKEN_KEY); err.needToken = true; }
        throw err;
      }
      const st = normalize(j.result);
      st.meta = Object.assign({ writable: true }, j.result.meta);
      return st;
    }
    return {
      name: 'Google Sheets',
      needsToken: () => !localStorage.getItem(TOKEN_KEY),
      setToken: t => localStorage.setItem(TOKEN_KEY, t),
      clearToken: () => localStorage.removeItem(TOKEN_KEY),
      load: () => call('load'),
      saveProfile: p => call('saveProfile', p),
      addCheck: c => call('addCheck', c),
      deleteCheck: at => call('deleteCheck', at),
      addBill: b => call('addBill', b),
      deleteBill: m => call('deleteBill', m),
      setupTriggers: () => call('setupTriggers')
    };
  }

  function createStore() {
    const cfg = window.APP_CONFIG || {};
    const q = new URLSearchParams(location.search);
    const source = q.get('source') || (cfg.API_URL ? 'sheets' : 'local');
    if (source === 'json' && q.get('json')) return JsonStore(q.get('json'));
    if (source === 'sheets' && cfg.API_URL) return SheetsStore(cfg.API_URL);
    return LocalStore(cfg.seedJson || ['data/sample.json']);
  }

  window.Store = { createStore, normalize, toJson };
})();
