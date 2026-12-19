/**
 * 내 SKT 모니터 — 저장 전용 API (Google Apps Script + Google Sheets)
 *
 * 화면(GitHub Pages)은 계산과 표시를 맡고, 이 스크립트는 데이터를 읽고 쓰기만 합니다.
 * 주고받는 형태(state):
 *   { profile: {...}, checks: [{ checkedAt, period:{start,end}, data:[...], voice:[...] }], bills: [{month, amount}] }
 *
 * 처음 한 번: 편집기에서 setup 을 실행하세요(권한 승인 → 시트 생성 → 초기 데이터 → 토큰 메일 → 매일 알림).
 */

const TZ = 'Asia/Seoul';
const SH_PROFILE = '프로필';
const SH_CHECKS = '조회기록';
const SH_BILLS = '청구';

const PROFILE_KEYS = ['carrier', 'plan', 'contractDate', 'contractType', 'commitment', 'device', 'sms',
  'monthlyFee', 'alertUsagePct', 'alertEmail'];
const PROFILE_DEFAULTS = { carrier: 'SKT', plan: '', contractDate: '', contractType: '', commitment: '',
  device: '', sms: '', monthlyFee: '', alertUsagePct: 80, alertEmail: true };

/* ---------- 처음 설정 ---------- */

function setup() {
  const ss = getSpreadsheet_();
  // 초기 데이터: Seed.gs(저장소에는 올리지 않는 파일)에 SEED가 있으면 비어 있을 때만 넣음
  if (typeof SEED !== 'undefined' && ss.getSheetByName(SH_CHECKS).getLastRow() < 2) {
    importSnapshot_(SEED);
  }
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('API_TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    props.setProperty('API_TOKEN', token);
  }
  if (typeof DASHBOARD_URL !== 'undefined') props.setProperty('DASHBOARD_URL', DASHBOARD_URL);
  setupTriggers();
  console.log('접속 토큰: ' + token);
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: '[내 SKT 모니터] 접속 토큰',
    body: '대시보드 화면에 처음 들어갈 때 아래 토큰을 한 번 입력하세요.\n\n' + token +
      '\n\n토큰을 바꾸려면 편집기에서 resetToken 을 실행하세요.\n시트: ' + ss.getUrl() +
      (typeof DASHBOARD_URL !== 'undefined' ? '\n대시보드: ' + DASHBOARD_URL : '')
  });
  return token;
}

function resetToken() {
  PropertiesService.getScriptProperties().deleteProperty('API_TOKEN');
  return setup();
}

/** 사용자가 준 형식의 JSON 한 건을 프로필 + 조회기록으로 넣습니다. */
function importSnapshot_(snap) {
  const p = {};
  PROFILE_KEYS.forEach(k => { if (snap[k] !== undefined) p[k] = snap[k]; });
  saveProfile(p);
  const checks = Array.isArray(snap.checks) ? snap.checks : [snap];
  checks.forEach(c => addCheck(c));
}

/* ---------- API ---------- */

const API = {
  load: () => loadState(),
  saveProfile: a => saveProfile(a),
  addCheck: a => addCheck(a),
  deleteCheck: a => deleteCheck(a),
  addBill: a => addBill(a),
  deleteBill: a => deleteBill(a),
  setupTriggers: () => setupTriggers()
};

function doGet(e) {
  if (!e || !e.parameter || !e.parameter.action) return ContentService.createTextOutput('내 SKT 모니터 API입니다.');
  let arg = null;
  if (e.parameter.arg) { try { arg = JSON.parse(e.parameter.arg); } catch (err) { arg = e.parameter.arg; } }
  return handle_(e.parameter.action, e.parameter.token, arg);
}

/** 화면은 Content-Type: text/plain 으로 JSON을 보내 CORS 사전 요청을 피합니다. */
function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { /* 잘못된 요청 */ }
  return handle_(body.action, body.token, body.arg);
}

function handle_(action, token, arg) {
  let out;
  try {
    const expected = PropertiesService.getScriptProperties().getProperty('API_TOKEN');
    if (!expected) throw new Error('아직 setup을 실행하지 않았습니다. 편집기에서 setup을 한 번 실행해 주세요.');
    if (!token || !safeEqual_(String(token), expected)) {
      Utilities.sleep(800);
      throw new Error('토큰이 맞지 않습니다.');
    }
    if (!Object.prototype.hasOwnProperty.call(API, action)) throw new Error('알 수 없는 요청입니다: ' + action);
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try { out = { ok: true, result: API[action](arg) }; } finally { lock.releaseLock(); }
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/* ---------- 시트 ---------- */

const HEADERS = {};
HEADERS[SH_PROFILE] = ['항목', '값'];
HEADERS[SH_CHECKS] = ['조회일', '기간 시작', '기간 끝', '구분', '항목', '총량(GB·분)', '사용(GB·초)', '잔여(GB·초)'];
HEADERS[SH_BILLS] = ['청구월', '금액(원)', '입력시각', '출처', '메모'];

/**
 * 저장할 스프레드시트: Config.gs(저장소에 올리지 않는 파일)의 SPREADSHEET_ID →
 * 스크립트 속성 SPREADSHEET_ID → 둘 다 없으면 새로 만듦.
 * 필요한 탭이 없으면 추가하고, 이미 있는 탭의 내용은 건드리지 않습니다.
 */
function getSpreadsheet_() {
  if (getSpreadsheet_.cache) return getSpreadsheet_.cache;
  const props = PropertiesService.getScriptProperties();
  const id = (typeof SPREADSHEET_ID !== 'undefined' && SPREADSHEET_ID) || props.getProperty('SPREADSHEET_ID');
  let ss;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); }
    catch (e) {
      throw new Error('저장할 시트(' + id + ')를 열 수 없습니다. 이 스크립트를 실행하는 계정(' +
        Session.getEffectiveUser().getEmail() + ')에 그 시트의 편집 권한을 주세요. 원래 오류: ' + e.message);
    }
  }
  else {
    ss = SpreadsheetApp.create('SKT 모바일 모니터');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  Object.keys(HEADERS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  getSpreadsheet_.cache = ss;
  return ss;
}

function sheet_(name) { return getSpreadsheet_().getSheetByName(name); }

function text_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v === null || v === undefined ? '' : v);
}

/* ---------- 읽기 ---------- */

function loadState() {
  return {
    profile: readProfile_(),
    checks: readChecks_(),
    bills: readBills_(),
    meta: {
      store: 'sheets',
      sheetUrl: getSpreadsheet_().getUrl(),
      triggerOn: ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'dailyCheck')
    }
  };
}

function readProfile_() {
  const p = Object.assign({}, PROFILE_DEFAULTS);
  sheet_(SH_PROFILE).getDataRange().getValues().slice(1).forEach(([k, v]) => {
    if (PROFILE_KEYS.indexOf(k) < 0) return;
    if (k === 'alertEmail') p[k] = v === true || String(v).toUpperCase() === 'TRUE';
    else if (k === 'alertUsagePct' || k === 'monthlyFee') p[k] = v === '' ? '' : Number(v);
    else p[k] = text_(v);
  });
  return p;
}

function readChecks_() {
  const sh = sheet_(SH_CHECKS);
  if (sh.getLastRow() < 2) return [];
  const map = {};
  sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().forEach(r => {
    const at = text_(r[0]);
    if (!at) return;
    const c = map[at] || (map[at] = { checkedAt: at, period: { start: text_(r[1]), end: text_(r[2]) }, data: [], voice: [] });
    if (r[3] === 'voice') {
      c.voice.push({ name: String(r[4]), totalMinutes: Number(r[5]) || 0, usedSeconds: Number(r[6]) || 0, remainingSeconds: Number(r[7]) || 0 });
    } else {
      c.data.push({ name: String(r[4]), totalGB: Number(r[5]) || 0, usedGB: Number(r[6]) || 0, remainingGB: Number(r[7]) || 0 });
    }
  });
  return Object.keys(map).sort().map(k => map[k]);
}

function readBills_() {
  const sh = sheet_(SH_BILLS);
  if (sh.getLastRow() < 2) return [];
  const map = {};
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(r => {
    const m = r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM') : String(r[0]);
    if (m) map[m] = Number(r[1]) || 0;
  });
  return Object.keys(map).sort().map(m => ({ month: m, amount: map[m] }));
}

/* ---------- 쓰기 ---------- */

function saveProfile(input) {
  const p = readProfile_();
  PROFILE_KEYS.forEach(k => { if (input && input[k] !== undefined) p[k] = input[k]; });
  const sh = sheet_(SH_PROFILE);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
  const rows = PROFILE_KEYS.map(k => [k, String(p[k])]);
  sh.getRange(2, 1, rows.length, 2).setNumberFormat('@').setValues(rows);
  return loadState();
}

/** 조회 한 건을 저장합니다. 같은 조회일이 있으면 바꿔 씁니다. */
function addCheck(c) {
  if (!c || !/^\d{4}-\d{2}-\d{2}$/.test(String(c.checkedAt))) throw new Error('조회일이 필요합니다 (YYYY-MM-DD).');
  const data = Array.isArray(c.data) ? c.data : [];
  const voice = Array.isArray(c.voice) ? c.voice : [];
  if (!data.length && !voice.length) throw new Error('데이터나 음성 값을 하나 이상 넣어 주세요.');
  removeCheckRows_(c.checkedAt);
  const start = (c.period && c.period.start) || c.checkedAt.slice(0, 8) + '01';
  const end = (c.period && c.period.end) || c.checkedAt;
  const rows = [];
  data.forEach(d => rows.push([c.checkedAt, start, end, 'data', d.name, num_(d.totalGB), num_(d.usedGB), num_(d.remainingGB)]));
  voice.forEach(v => rows.push([c.checkedAt, start, end, 'voice', v.name, num_(v.totalMinutes), num_(v.usedSeconds), num_(v.remainingSeconds)]));
  const sh = sheet_(SH_CHECKS);
  const at = sh.getLastRow() + 1;
  sh.getRange(at, 1, rows.length, 3).setNumberFormat('@');
  sh.getRange(at, 1, rows.length, 8).setValues(rows);
  return loadState();
}

function deleteCheck(checkedAt) {
  removeCheckRows_(String(checkedAt));
  return loadState();
}

function removeCheckRows_(checkedAt) {
  const sh = sheet_(SH_CHECKS);
  if (sh.getLastRow() < 2) return;
  const col = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = col.length - 1; i >= 0; i--) if (text_(col[i][0]) === checkedAt) sh.deleteRow(i + 2);
}

function addBill(b) {
  const amount = num_(b && b.amount);
  if (!amount || amount <= 0) throw new Error('청구 금액을 입력해 주세요.');
  const month = /^\d{4}-\d{2}$/.test(String(b.month)) ? b.month : Utilities.formatDate(new Date(), TZ, 'yyyy-MM');
  removeBillRows_(month);
  sheet_(SH_BILLS).appendRow(["'" + month, amount, new Date(), b.source || '직접 입력', b.memo || '']);
  return loadState();
}

function deleteBill(month) {
  removeBillRows_(String(month));
  return loadState();
}

function removeBillRows_(month) {
  const sh = sheet_(SH_BILLS);
  if (sh.getLastRow() < 2) return;
  const col = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = col.length - 1; i >= 0; i--) {
    const m = col[i][0] instanceof Date ? Utilities.formatDate(col[i][0], TZ, 'yyyy-MM') : String(col[i][0]);
    if (m === month) sh.deleteRow(i + 2);
  }
}

function num_(v) {
  if (v === '' || v === null || v === undefined) return '';
  const n = Number(String(v).replace(/,/g, ''));
  return isNaN(n) ? '' : n;
}

/* ---------- 매일 알림 ---------- */

function setupTriggers() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'dailyCheck')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyCheck').timeBased().everyDays(1).atHour(8).inTimezone(TZ).create();
  return loadState();
}

/** 마지막 조회값 기준으로 데이터 소진이 가까우면 메일로 알립니다(항목·달마다 한 번). */
function dailyCheck() {
  const st = loadState();
  if (!st.profile.alertEmail || !st.checks.length) return;
  const c = st.checks[st.checks.length - 1];
  const threshold = Number(st.profile.alertUsagePct) || 80;
  const s = parseYmd_(c.period.start), e = parseYmd_(c.period.end);
  if (!s || !e) return;
  const monthEnd = new Date(e.getFullYear(), e.getMonth() + 1, 0);
  const elapsed = Math.round((e - s) / 86400000) + 1;
  const daysLeft = Math.round((monthEnd - e) / 86400000);
  const props = PropertiesService.getScriptProperties();
  const ym = c.period.start.slice(0, 7);
  const msgs = [];
  c.data.forEach(d => {
    if (!d.totalGB) return;
    const pct = Math.round(d.usedGB / d.totalGB * 100);
    const avg = d.usedGB / Math.max(1, elapsed);
    const runOut = avg > 0 ? d.remainingGB / avg : Infinity;
    if (pct >= threshold && !props.getProperty('A_PCT_' + ym + d.name)) {
      msgs.push('📶 ' + d.name + '를 ' + pct + '% 썼습니다 (' + d.usedGB + ' / ' + d.totalGB + 'GB).');
      props.setProperty('A_PCT_' + ym + d.name, '1');
    }
    if (daysLeft > 0 && runOut < daysLeft && !props.getProperty('A_RUN_' + ym + d.name)) {
      const at = new Date(e); at.setDate(at.getDate() + Math.floor(runOut));
      msgs.push('⏳ ' + d.name + ': 지금 속도면 ' + Utilities.formatDate(at, TZ, 'M월 d일') + '쯤 다 씁니다. ' +
        '남은 ' + daysLeft + '일 동안 하루 ' + (Math.round(d.remainingGB / daysLeft * 100) / 100) + 'GB 이하로 쓰시면 됩니다.');
      props.setProperty('A_RUN_' + ym + d.name, '1');
    }
  });
  if (!msgs.length) return;
  const url = props.getProperty('DASHBOARD_URL');
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: '[내 SKT 모니터] 데이터 사용 알림',
    body: msgs.join('\n\n') + '\n\n(' + c.checkedAt + ' 조회값 기준)' + (url ? '\n대시보드: ' + url : '')
  });
}

function parseYmd_(s) {
  const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
