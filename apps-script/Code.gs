/**
 * 경제 게임 부스 · 전자 지갑 데이터 서버 (Google Apps Script)
 *
 * 1) 아래 세 값을 바꾼 뒤 저장하세요.
 *    STAFF_PIN  : 부스 운영 학생들이 기기에서 한 번 입력하는 PIN
 *    ADMIN_PIN  : 선생님(관리자)용 PIN. 잔액 조정·정산 취소에 사용
 *    START_AMOUNT : 입장 시 지급 금액
 *    (PLAY_LIMITS 에서 게임별 참여 횟수도 바꿀 수 있어요)
 * 2) 배포 → 새 배포 → 유형: 웹 앱 → 실행: 나, 액세스: 모든 사용자 → 배포
 * 3) 나온 웹 앱 URL을 사이트의 config.js 에 넣으면 끝입니다.
 *
 * 시트(wallets, tx, plays)는 처음 요청이 올 때 자동으로 만들어집니다.
 * 이 파일은 공개 저장소에 올라가 있으니, 실제 PIN은 구글 쪽에서만 바꾸세요.
 */
const STAFF_PIN = 'CHANGE_ME';
const ADMIN_PIN = 'CHANGE_ME_ADMIN';
const START_AMOUNT = 100000;
/* 게임별로 한 사람이 참여할 수 있는 횟수 */
const PLAY_LIMITS = { anchor: 1, stock: 4, blackjack: 4, roulette: 4, timer: 4, invest: 1 };

const SHEETS = {
  wallets: ['번호', '닉네임', '잔액', '발급시각', '정산여부', '정산시각', '최종금액'],
  tx: ['시각', '번호', '부스', '종류', '금액', '거래후잔액', '메모', '게임ID'],
  plays: ['번호', '부스', '상태', '베팅', '지급', '시작시각', '종료시각', '게임ID'],
  invest: ['번호', '닉네임', '배분', '시각', '예측']
};
const INVEST_BUDGET = 1000000, INVEST_STEP = 100000; // 모의투자 가상 투자금과 단위
const INVEST_MAX = 700000; // 한 상품에 담을 수 있는 최대 금액 (분산투자 규칙)
const BOOTHS = ['anchor', 'stock', 'blackjack', 'roulette', 'timer', 'invest'];

/* ---------------- 진입점 ---------------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  return run_(p.action || 'ping', p);
}
function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return out_({ ok: false, code: 'BAD_JSON', msg: '요청 형식이 잘못됐어요.' }); }
  return run_(body.action, body);
}

function run_(action, p) {
  try {
    if (STAFF_PIN === 'CHANGE_ME' || ADMIN_PIN === 'CHANGE_ME_ADMIN')
      return out_({ ok: false, code: 'NOT_CONFIGURED', msg: 'Code.gs 맨 위의 PIN을 먼저 바꿔 주세요.' });
    const open = { ping: ping_, hall: hall_, investBoard: investBoard_, me: me_ };
    if (open[action]) return out_(open[action](p));

    const role = roleOf_(p.pin);
    if (!role) return out_({ ok: false, code: 'BAD_PIN', msg: 'PIN이 맞지 않아요.' });
    const staff = { auth: () => ({ ok: true, role: role }), wallet: wallet_, issue: issue_, bet: bet_, payout: payout_, settle: settle_, stats: stats_, push: push_, pull: pull_, raise: raise_, investGet: investGet_, invest: invest_ };
    const admin = { history: history_, adjust: adjust_, unsettle: unsettle_, resetPlay: resetPlay_, investReveal: investReveal_, investHide: investHide_, investReset: investReset_, cardTokens: cardTokens_ };
    if (staff[action]) return out_(withLock_(action, () => staff[action](p, role)));
    if (admin[action]) {
      if (role !== 'admin') return out_({ ok: false, code: 'ADMIN_ONLY', msg: '관리자 PIN이 필요해요.' });
      return out_(withLock_(action, () => admin[action](p)));
    }
    return out_({ ok: false, code: 'UNKNOWN', msg: '알 수 없는 요청이에요: ' + action });
  } catch (err) {
    return out_({ ok: false, code: 'SERVER', msg: '서버 오류: ' + err.message });
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function roleOf_(pin) {
  pin = String(pin || '');
  if (pin && pin === ADMIN_PIN) return 'admin';
  if (pin && pin === STAFF_PIN) return 'staff';
  return null;
}
const READ_ONLY = { auth: 1, wallet: 1, stats: 1, history: 1, push: 1, pull: 1, investGet: 1 };
function withLock_(action, fn) {
  if (READ_ONLY[action]) return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, code: 'BUSY', msg: '요청이 몰리고 있어요. 잠시 후 다시 눌러 주세요.' };
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ---------------- 시트 도우미 ---------------- */
function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (name === 'wallets') sh.getRange('A:A').setNumberFormat('@');
    if (name === 'plays') sh.getRange('A:A').setNumberFormat('@');
    if (name === 'tx') sh.getRange('B:B').setNumberFormat('@');
    if (name === 'invest') sh.getRange('A:A').setNumberFormat('@');
  }
  return sh;
}
function rows_(name) {
  const sh = sheet_(name);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, SHEETS[name].length).getValues();
}
/* 예전에 만든 시트에 새 열 제목이 없으면 채워 넣기 */
function ensureHeader_(name) {
  const sh = sheet_(name), h = SHEETS[name];
  const cur = sh.getRange(1, 1, 1, h.length).getValues()[0];
  if (cur.some((v, i) => v !== h[i])) sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold');
}
/* 카드 번호는 3자리로 맞춰요: 1, 01, 001 → '001' (4자리 이상은 그대로) */
function normId_(id) {
  let s = String(id == null ? '' : id).trim().replace(/[^0-9A-Za-z-]/g, '');
  if (/^[0-9]{1,3}$/.test(s)) s = ('00' + s).slice(-3);
  if (!s || s.length > 20) throw new Error('참가 번호가 올바르지 않아요.');
  return s;
}
/* 시트가 번호를 숫자로 바꿔 저장했어도(001 → 1) 같은 카드로 읽기. 번호 칸 서식이 '일반 텍스트'가 아니면 생기는 일 */
function idStr_(v) {
  let s = String(v == null ? '' : v).trim().replace(/^'/, '');
  if (/^[0-9]{1,3}$/.test(s)) s = ('00' + s).slice(-3);
  return s;
}
/* 앞으로 새로 쓰는 번호는 글자로 저장되게, 번호 칸을 '일반 텍스트' 서식으로 맞춰 둠(이미 맞으면 그대로) */
function textCol_(name, col) {
  try { const sh = sheet_(name); if (sh.getRange(2, col).getNumberFormat() !== '@') sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@'); } catch (e) { }
}
function findWallet_(id) {
  const data = rows_('wallets');
  for (let i = 0; i < data.length; i++) {
    if (idStr_(data[i][0]) === id) return { row: i + 2, w: walletObj_(data[i]) };
  }
  return null;
}
function walletObj_(r) {
  return { id: idStr_(r[0]), nickname: String(r[1]), balance: Number(r[2]) || 0, issuedAt: r[3] ? new Date(r[3]).getTime() : null,
    settled: r[4] === true || r[4] === 'TRUE', settledAt: r[5] ? new Date(r[5]).getTime() : null, final: r[6] === '' ? null : Number(r[6]) };
}
function setBalance_(row, bal) { sheet_('wallets').getRange(row, 3).setValue(bal); }
function addTx_(id, booth, type, amount, after, memo, playId) {
  sheet_('tx').appendRow([new Date(), id, booth || '', type, amount, after, memo || '', playId || '']);
}
function playsOf_(id) {
  return rows_('plays').map((r, i) => ({ row: i + 2, id: idStr_(r[0]), booth: String(r[1]), status: String(r[2]), bet: Number(r[3]) || 0, pay: r[4] === '' ? null : Number(r[4]), playId: String(r[7]) }))
    .filter(p => p.id === id);
}
function err_(code, msg, extra) { return Object.assign({ ok: false, code: code, msg: msg }, extra || {}); }
function money_(v) {
  const n = Math.round(Number(v));
  if (!isFinite(n) || n < 0 || n > 100000000) throw new Error('금액이 올바르지 않아요.');
  return n;
}

/* ---------------- 공개 요청 ---------------- */
/* 사이트가 '배포된 코드가 최신인지' 확인하는 번호. 사이트(js/main.js)의 NEED_VER 와 같이 올려요 */
const CODE_VERSION = 2; // 2: 시트가 001을 1로 저장해도 같은 카드로 찾음
function ping_() { return { ok: true, ver: CODE_VERSION, start: START_AMOUNT, booths: BOOTHS, limits: PLAY_LIMITS }; }

function hall_(p) {
  const all = rows_('wallets').map(walletObj_);
  const settled = all.filter(w => w.settled && w.final != null)
    .sort((a, b) => b.final - a.final || a.settledAt - b.settledAt);
  const limit = Math.min(300, Number(p.limit) || 100);
  const avg = settled.length ? settled.reduce((s, w) => s + w.final, 0) / settled.length : null;
  return { ok: true, start: START_AMOUNT, issued: all.length, settledCount: settled.length, avgFinal: avg,
    list: settled.slice(0, limit).map(w => ({ nickname: w.nickname, final: w.final, t: w.settledAt })) };
}

/* ---------------- 운영자 요청 ---------------- */
function wallet_(p) {
  const id = normId_(p.id);
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요. 입구에서 먼저 발급받아야 해요.', { id: id });
  const plays = playsOf_(id);
  return { ok: true, wallet: f.w, played: plays.map(x => x.booth), pending: plays.filter(x => x.status === '진행중').map(x => ({ booth: x.booth, bet: x.bet, playId: x.playId })) };
}

function issue_(p) {
  const id = normId_(p.id);
  const nick = String(p.nickname || '').trim().slice(0, 12);
  if (!nick) return err_('NO_NICK', '닉네임을 입력해 주세요.');
  if (findWallet_(id)) return err_('EXISTS', id + '번은 이미 발급된 카드예요.');
  textCol_('wallets', 1); textCol_('plays', 1); textCol_('tx', 2); textCol_('invest', 1);
  sheet_('wallets').appendRow([id, nick, START_AMOUNT, new Date(), false, '', '']);
  addTx_(id, 'entry', '발급', START_AMOUNT, START_AMOUNT, nick);
  return { ok: true, wallet: { id: id, nickname: nick, balance: START_AMOUNT, settled: false } };
}

function bet_(p) {
  const id = normId_(p.id), booth = String(p.booth || '');
  if (BOOTHS.indexOf(booth) < 0) return err_('BAD_BOOTH', '알 수 없는 부스예요.');
  const amount = money_(p.amount);
  if (amount <= 0) return err_('BAD_AMOUNT', '베팅 금액을 확인해 주세요.');
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요.');
  if (f.w.settled) return err_('SETTLED', '이미 최종 정산을 마친 카드예요.');
  const mine = playsOf_(id).filter(x => x.booth === booth);
  const limit = PLAY_LIMITS[booth] || 1;
  if (mine.some(x => x.status === '진행중')) return err_('PENDING_PLAY', '이 카드로 진행 중인 게임이 아직 끝나지 않았어요.');
  if (mine.length >= limit) return err_('ALREADY_PLAYED', limit === 1 ? '이미 이 게임에 참여한 카드예요.' : '이 게임은 ' + limit + '번까지 참여할 수 있어요. 이미 다 참여했어요.');
  if (amount > f.w.balance) return err_('NO_MONEY', '잔액이 부족해요. 현재 잔액: ' + f.w.balance.toLocaleString() + '원', { balance: f.w.balance });
  const after = f.w.balance - amount;
  const playId = booth + '-' + id + '-' + Date.now();
  setBalance_(f.row, after);
  sheet_('plays').appendRow([id, booth, '진행중', amount, '', new Date(), '', playId]);
  addTx_(id, booth, '베팅', -amount, after, '', playId);
  return { ok: true, balance: after, playId: playId, nickname: f.w.nickname };
}

function payout_(p) {
  const id = normId_(p.id), playId = String(p.playId || '');
  const amount = money_(p.amount);
  const play = playsOf_(id).filter(x => x.playId === playId)[0];
  if (!play) return err_('NO_PLAY', '진행 중인 게임을 찾을 수 없어요.');
  const f = findWallet_(id);
  if (play.status === '완료') return { ok: true, balance: f.w.balance, already: true };
  const after = f.w.balance + amount;
  setBalance_(f.row, after);
  sheet_('plays').getRange(play.row, 3, 1, 5).setValues([['완료', play.bet, amount, sheet_('plays').getRange(play.row, 6).getValue(), new Date()]]);
  addTx_(id, play.booth, '지급', amount, after, String(p.memo || '').slice(0, 200), playId);
  return { ok: true, balance: after };
}

function settle_(p) {
  const id = normId_(p.id);
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요.');
  if (f.w.settled) return err_('SETTLED', '이미 정산한 카드예요. 최종 금액: ' + Number(f.w.final).toLocaleString() + '원', { final: f.w.final });
  const pend = playsOf_(id).filter(x => x.status === '진행중');
  if (pend.length) return err_('PENDING', '아직 끝나지 않은 게임이 있어요: ' + pend.map(x => x.booth).join(', '));
  const now = new Date();
  sheet_('wallets').getRange(f.row, 5, 1, 3).setValues([[true, now, f.w.balance]]);
  addTx_(id, 'exit', '정산', 0, f.w.balance, '');
  const settled = rows_('wallets').map(walletObj_).filter(w => w.settled && w.final != null);
  const rank = settled.filter(w => w.id !== id && w.final >= f.w.balance).length + 1; // 같은 금액이면 먼저 정산한 사람이 위
  return { ok: true, final: f.w.balance, nickname: f.w.nickname, rank: rank, total: settled.length };
}

function stats_() {
  const all = rows_('wallets').map(walletObj_);
  const plays = rows_('plays');
  const booths = {};
  BOOTHS.forEach(b => booths[b] = { plays: 0, bet: 0, pay: 0, pending: 0 });
  plays.forEach(r => { const b = booths[r[1]]; if (!b) return; b.plays++; b.bet += Number(r[3]) || 0; b.pay += Number(r[4]) || 0; if (r[2] === '진행중') b.pending++; });
  return { ok: true, issued: all.length, settled: all.filter(w => w.settled).length,
    circulating: all.filter(w => !w.settled).reduce((s, w) => s + w.balance, 0), booths: booths };
}

/* ---------------- 관리자 요청 ---------------- */
function history_(p) {
  const id = normId_(p.id);
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요.');
  const tx = rows_('tx').filter(r => idStr_(r[1]) === id).map(r => ({ t: new Date(r[0]).getTime(), booth: r[2], type: r[3], amount: r[4], after: r[5], memo: r[6] }));
  return { ok: true, wallet: f.w, tx: tx, plays: playsOf_(id).map(x => ({ booth: x.booth, status: x.status, bet: x.bet, pay: x.pay })) };
}
function adjust_(p) {
  const id = normId_(p.id);
  const delta = Math.round(Number(p.delta));
  if (!isFinite(delta) || delta === 0) return err_('BAD_AMOUNT', '조정 금액을 확인해 주세요.');
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요.');
  const after = f.w.balance + delta;
  if (after < 0) return err_('NEGATIVE', '잔액이 0원 아래로 내려갈 수 없어요.');
  setBalance_(f.row, after);
  if (f.w.settled) sheet_('wallets').getRange(f.row, 7).setValue(after);
  addTx_(id, 'admin', '조정', delta, after, String(p.memo || '관리자 조정').slice(0, 200));
  return { ok: true, balance: after };
}
function unsettle_(p) {
  const id = normId_(p.id);
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요.');
  sheet_('wallets').getRange(f.row, 5, 1, 3).setValues([[false, '', '']]);
  addTx_(id, 'admin', '정산취소', 0, f.w.balance, '');
  return { ok: true };
}
function resetPlay_(p) {
  const id = normId_(p.id), booth = String(p.booth || '');
  const list = playsOf_(id).filter(x => x.booth === booth);
  if (!list.length) return err_('NO_PLAY', '해당 부스 참여 기록이 없어요.');
  const f = findWallet_(id);
  let refund = 0;
  list.sort((a, b) => b.row - a.row).forEach(x => { if (x.status === '진행중') refund += x.bet; sheet_('plays').deleteRow(x.row); });
  if (refund) { setBalance_(f.row, f.w.balance + refund); }
  addTx_(id, booth, '참여기록삭제', refund, f.w.balance + refund, refund ? '진행 중이던 베팅금 환불' : '');
  return { ok: true, refund: refund, balance: f.w.balance + refund };
}

/* ---------------- 휴대폰 → 패드 카드 전달 ----------------
 * 운영자 휴대폰이 QR을 찍으면 push, 같은 스테이션의 패드가 pull 로 받아 가요.
 * 시트가 아니라 캐시(2분 보관)에 잠깐 담아 두기 때문에 기록이 남지 않고 빨라요. */
function station_(s) {
  const v = String(s || '').trim().replace(/[^0-9A-Za-z_-]/g, '').slice(0, 30);
  if (!v) throw new Error('스테이션 이름이 없어요.');
  return 'st_' + v;
}
function push_(p) {
  const key = station_(p.station), id = normId_(p.id);
  CacheService.getScriptCache().put(key, JSON.stringify({ id: id, t: Date.now() }), 120);
  return { ok: true };
}
function pull_(p) {
  const key = station_(p.station), cache = CacheService.getScriptCache();
  const v = cache.get(key);
  if (!v) return { ok: true, id: null };
  cache.remove(key);
  const o = JSON.parse(v);
  return { ok: true, id: o.id, t: o.t };
}

/* ---------------- 추가 베팅 (블랙잭 추가 투자·보험 가입) ---------------- */
function raise_(p) {
  const id = normId_(p.id), playId = String(p.playId || '');
  const amount = money_(p.amount);
  if (amount <= 0) return err_('BAD_AMOUNT', '금액을 확인해 주세요.');
  const play = playsOf_(id).filter(x => x.playId === playId)[0];
  if (!play || play.status !== '진행중') return err_('NO_PLAY', '진행 중인 게임을 찾을 수 없어요.');
  const f = findWallet_(id);
  if (amount > f.w.balance) return err_('NO_MONEY', '잔액이 부족해요. 현재 잔액: ' + f.w.balance.toLocaleString() + '원', { balance: f.w.balance });
  const after = f.w.balance - amount;
  setBalance_(f.row, after);
  sheet_('plays').getRange(play.row, 4).setValue(play.bet + amount);
  addTx_(id, play.booth, '추가베팅', -amount, after, String(p.memo || '').slice(0, 100), playId);
  return { ok: true, balance: after, totalBet: play.bet + amount };
}

/* ---------------- 간이 모의투자 ----------------
 * 지갑 돈과 별개로, 가상 투자금 100만 원을 상품에 나눠 담아요. 카드당 한 번.
 * 축제가 끝나면 관리자가 상품별 수익률을 입력하고 공개하면 순위가 나와요. */
function investRows_() {
  return rows_('invest').map((r, i) => {
    let a = {}; try { a = JSON.parse(r[2]); } catch (e) { }
    return { row: i + 2, id: idStr_(r[0]), nickname: String(r[1]), alloc: a, t: r[3] ? new Date(r[3]).getTime() : 0, predict: r[4] === '' || r[4] == null ? null : Number(r[4]) };
  });
}
function investState_() {
  const pr = PropertiesService.getScriptProperties();
  let returns = null; try { returns = JSON.parse(pr.getProperty('INVEST_RETURNS') || 'null'); } catch (e) { }
  return { revealed: pr.getProperty('INVEST_REVEALED') === 'true', returns: returns };
}
function investGet_(p) {
  const id = normId_(p.id);
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요. 입구에서 먼저 발급받아야 해요.');
  const v = investRows_().filter(x => x.id === id)[0];
  return { ok: true, nickname: f.w.nickname, vote: v ? { alloc: v.alloc, t: v.t } : null, revealed: investState_().revealed };
}
function invest_(p) {
  const id = normId_(p.id);
  const f = findWallet_(id);
  if (!f) return err_('NO_WALLET', id + '번 지갑이 없어요.');
  if (investState_().revealed) return err_('CLOSED', '결과가 이미 공개돼서 투자를 받을 수 없어요.');
  if (investRows_().some(x => x.id === id)) return err_('ALREADY_PLAYED', '이미 모의투자에 참여한 카드예요.');
  const a = p.alloc || {}, clean = {};
  let sum = 0, n = 0;
  for (const k in a) {
    if (!/^[a-z0-9_]{1,20}$/.test(k) || ++n > 8) return err_('BAD_ALLOC', '투자 상품이 올바르지 않아요.');
    const v = Math.round(Number(a[k]));
    if (!(v >= 0) || v % INVEST_STEP) return err_('BAD_ALLOC', '투자 금액이 올바르지 않아요.');
    if (v > INVEST_MAX) return err_('BAD_ALLOC', '한 상품에는 최대 ' + INVEST_MAX.toLocaleString() + '원까지 담을 수 있어요.');
    if (v) clean[k] = v; sum += v;
  }
  if (sum !== INVEST_BUDGET) return err_('BAD_ALLOC', '투자금 ' + INVEST_BUDGET.toLocaleString() + '원을 모두 나눠 담아야 해요.');
  const pred = Math.round(Number(p.predict));
  if (!isFinite(pred) || pred < 0 || pred > 1000) return err_('BAD_PREDICT', '예측 수익률은 0 ~ 1000% 사이로 입력해 주세요.');
  ensureHeader_('invest');
  sheet_('invest').appendRow([id, f.w.nickname, JSON.stringify(clean), new Date(), pred]);
  return { ok: true };
}
function investBoard_(p) {
  const rows = investRows_(), st = investState_();
  const pop = {};
  rows.forEach(r => { for (const k in r.alloc) pop[k] = (pop[k] || 0) + r.alloc[k]; });
  const out = { ok: true, count: rows.length, budget: INVEST_BUDGET, popular: pop, revealed: st.revealed };
  if (!st.revealed || !st.returns) return out;
  const R = st.returns;
  const best = Math.max.apply(null, Object.keys(R).map(k => Number(R[k]) || 0)); // 가장 많이 오른 상품의 수익률
  /* 순위: 최종 금액 → (같으면) 최고 수익률에 더 가깝게 예측 → (같으면) 먼저 투자 */
  const list = rows.map(r => {
    let v = 0; for (const k in r.alloc) v += r.alloc[k] * (1 + (Number(R[k]) || 0) / 100);
    const diff = r.predict == null ? Infinity : Math.abs(r.predict - best);
    return { nickname: r.nickname, value: Math.round(v), ret: (v - INVEST_BUDGET) / INVEST_BUDGET * 100, t: r.t, alloc: r.alloc, predict: r.predict, diff: diff };
  }).sort((a, b) => b.value - a.value || a.diff - b.diff || a.t - b.t);
  list.forEach(x => { if (x.diff === Infinity) x.diff = null; });
  out.returns = R; out.best = best;
  out.list = list.slice(0, Math.min(300, Number(p.limit) || 100));
  return out;
}
function investReveal_(p) {
  const r = p.returns || {}, clean = {};
  for (const k in r) {
    if (!/^[a-z0-9_]{1,20}$/.test(k)) return err_('BAD', '상품 이름이 올바르지 않아요.');
    const v = Number(r[k]);
    if (!isFinite(v) || v < -100 || v > 1000) return err_('BAD', '수익률은 -100% ~ 1000% 사이로 입력해 주세요.');
    clean[k] = v;
  }
  PropertiesService.getScriptProperties().setProperties({ INVEST_RETURNS: JSON.stringify(clean), INVEST_REVEALED: 'true' });
  return { ok: true };
}
function investHide_() { PropertiesService.getScriptProperties().setProperty('INVEST_REVEALED', 'false'); return { ok: true }; }
function investReset_() {
  const sh = sheet_('invest'); if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
  PropertiesService.getScriptProperties().setProperties({ INVEST_RETURNS: 'null', INVEST_REVEALED: 'false' });
  return { ok: true };
}

/* ---------------- 학생용 '내 지갑' 조회 ----------------
 * 카드 QR에는 me.html#번호.확인코드 가 들어가요. 확인코드는 서버만 아는 비밀값으로 만들어서,
 * 번호만 바꿔서는 다른 사람 잔액을 볼 수 없어요. 비밀값은 처음 쓸 때 자동으로 만들어져요. */
const TOKEN_ABC = 'abcdefghijkmnpqrstuvwxyz23456789';
function secret_() {
  const pr = PropertiesService.getScriptProperties();
  let s = pr.getProperty('CARD_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); pr.setProperty('CARD_SECRET', s); }
  return s;
}
function token_(id) {
  const sig = Utilities.computeHmacSha256Signature(String(id), secret_());
  let t = ''; for (let i = 0; i < 6; i++) t += TOKEN_ABC[sig[i] & 31];
  return t;
}
function cardTokens_(p) {
  const from = Math.max(0, Math.floor(Number(p.from) || 0)), count = Math.min(1000, Math.max(1, Math.floor(Number(p.count) || 1)));
  const list = [];
  for (let i = 0; i < count; i++) { const id = normId_(from + i); list.push({ id: id, k: token_(id) }); }
  return { ok: true, list: list };
}
function me_(p) {
  const id = normId_(p.id);
  if (String(p.k || '') !== token_(id)) return err_('BAD_CODE', 'QR 코드가 올바르지 않아요. 카드의 QR을 다시 찍어 주세요.');
  const f = findWallet_(id);
  if (!f) return { ok: true, id: id, issued: false };
  const plays = playsOf_(id), count = {};
  plays.forEach(x => count[x.booth] = (count[x.booth] || 0) + 1);
  const out = { ok: true, id: id, issued: true, nickname: f.w.nickname, balance: f.w.balance, start: START_AMOUNT,
    settled: f.w.settled, final: f.w.final, plays: count, limits: PLAY_LIMITS,
    pending: plays.some(x => x.status === '진행중'), invested: investRows_().some(x => x.id === id) };
  if (f.w.settled) {
    const s = rows_('wallets').map(walletObj_).filter(w => w.settled && w.final != null).sort((a, b) => b.final - a.final || a.settledAt - b.settledAt);
    out.rank = s.findIndex(w => w.id === id) + 1; out.total = s.length;
  }
  return out;
}
