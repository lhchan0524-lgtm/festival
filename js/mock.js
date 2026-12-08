/* 연습 모드 서버: config.js 의 apiUrl 이 "mock" 일 때만 사용돼요.
   구글 앱스 스크립트(Code.gs)와 같은 규칙으로 동작하지만, 데이터는 이 브라우저에만 저장돼요.
   연습용 PIN: 운영자 1234 · 관리자 0000 */
window.MockServer = (() => {
  const STAFF = '1234', ADMIN = '0000', START = 100000, BOOTHS = ['anchor', 'stock', 'blackjack', 'roulette', 'timer', 'invest'], LIMITS = { anchor: 1, stock: 4, blackjack: 4, roulette: 4, timer: 4, invest: 1 };
  const K = 'mock_db';
  const blank = () => ({ wallets: [], plays: [], tx: [], invest: [], inv: { revealed: false, returns: null } });
  const load = () => { try { return Object.assign(blank(), JSON.parse(localStorage.getItem(K)) || {}) } catch (e) { return blank() } };
  const BUDGET = 1000000, STEP = 100000, IMAX = 700000;
  const save = db => { try { localStorage.setItem(K, JSON.stringify(db)) } catch (e) { } };
  const err = (code, msg, extra) => Object.assign({ ok: false, code, msg }, extra || {});
  const norm = id => { const s = String(id == null ? '' : id).trim().replace(/[^0-9A-Za-z-]/g, ''); return /^[0-9]{1,3}$/.test(s) ? ('00' + s).slice(-3) : s; };
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const ABC = 'abcdefghijkmnpqrstuvwxyz23456789';
  const token = id => { let h = 2166136261; const s = 'mock-secret:' + id; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } let t = ''; for (let i = 0; i < 6; i++) { t += ABC[h & 31]; h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0; } return t; };
  return async function (action, p) {
    await delay(250);
    const db = load(), now = Date.now();
    const tx = (id, booth, type, amount, after, memo, playId) => db.tx.push({ t: now, id, booth, type, amount, after, memo: memo || '', playId: playId || '' });
    const W = id => db.wallets.find(w => w.id === id);
    if (action === 'ping') return { ok: true, start: START, booths: BOOTHS, limits: LIMITS };
    if (action === 'hall') {
      const s = db.wallets.filter(w => w.settled).sort((a, b) => b.final - a.final || a.settledAt - b.settledAt);
      return { ok: true, start: START, issued: db.wallets.length, settledCount: s.length, avgFinal: s.length ? s.reduce((x, w) => x + w.final, 0) / s.length : null, list: s.slice(0, 100).map(w => ({ nickname: w.nickname, final: w.final, t: w.settledAt })) };
    }
    if (action === 'me') {
      const id = norm(p.id);
      if (String(p.k || '') !== token(id)) return err('BAD_CODE', 'QR 코드가 올바르지 않아요. 카드의 QR을 다시 찍어 주세요.');
      const w = W(id); if (!w) return { ok: true, id, issued: false };
      const pl = db.plays.filter(x => x.id === id), count = {}; pl.forEach(x => count[x.booth] = (count[x.booth] || 0) + 1);
      const out = { ok: true, id, issued: true, nickname: w.nickname, balance: w.balance, start: START, settled: w.settled, final: w.final, plays: count, limits: LIMITS, pending: pl.some(x => x.status === '진행중'), invested: db.invest.some(x => x.id === id) };
      if (w.settled) { const s = db.wallets.filter(x => x.settled).sort((a, b) => b.final - a.final || a.settledAt - b.settledAt); out.rank = s.findIndex(x => x.id === id) + 1; out.total = s.length; }
      return out;
    }
    if (action === 'investBoard') {
      const pop = {}; db.invest.forEach(r => { for (const k in r.alloc) pop[k] = (pop[k] || 0) + r.alloc[k]; });
      const out = { ok: true, count: db.invest.length, budget: BUDGET, popular: pop, revealed: db.inv.revealed };
      if (!db.inv.revealed || !db.inv.returns) return out;
      const R = db.inv.returns, best = Math.max(...Object.values(R).map(v => +v || 0));
      out.returns = R; out.best = best;
      out.list = db.invest.map(r => { let v = 0; for (const k in r.alloc) v += r.alloc[k] * (1 + (+R[k] || 0) / 100); const diff = r.predict == null ? Infinity : Math.abs(r.predict - best); return { nickname: r.nickname, value: Math.round(v), ret: (v - BUDGET) / BUDGET * 100, t: r.t, alloc: r.alloc, predict: r.predict, diff }; }).sort((a, b) => b.value - a.value || a.diff - b.diff || a.t - b.t);
      out.list.forEach(x => { if (x.diff === Infinity) x.diff = null; });
      return out;
    }
    const role = p.pin === ADMIN ? 'admin' : p.pin === STAFF ? 'staff' : null;
    if (!role) return err('BAD_PIN', 'PIN이 맞지 않아요.');
    if (['history', 'adjust', 'unsettle', 'resetPlay', 'investReveal', 'investHide', 'investReset', 'cardTokens'].includes(action) && role !== 'admin') return err('ADMIN_ONLY', '관리자 PIN이 필요해요.');
    const id = norm(p.id);
    let r;
    switch (action) {
      case 'auth': return { ok: true, role };
      case 'push': { if (!id) return err('BAD_ID', '참가 번호가 올바르지 않아요.'); localStorage.setItem('mock_st_' + p.station, JSON.stringify({ id, t: now })); return { ok: true }; }
      case 'pull': { const k = 'mock_st_' + p.station, v = localStorage.getItem(k); if (!v) return { ok: true, id: null }; localStorage.removeItem(k); return Object.assign({ ok: true }, JSON.parse(v)); }
      case 'wallet': {
        const w = W(id); if (!w) return err('NO_WALLET', id + '번 지갑이 없어요. 입구에서 먼저 발급받아야 해요.', { id });
        const pl = db.plays.filter(x => x.id === id);
        return { ok: true, wallet: w, played: pl.map(x => x.booth), pending: pl.filter(x => x.status === '진행중').map(x => ({ booth: x.booth, bet: x.bet, playId: x.playId })) };
      }
      case 'issue': {
        const nick = String(p.nickname || '').trim().slice(0, 12);
        if (!id) return err('BAD_ID', '참가 번호가 올바르지 않아요.');
        if (!nick) return err('NO_NICK', '닉네임을 입력해 주세요.');
        if (W(id)) return err('EXISTS', id + '번은 이미 발급된 카드예요.');
        const w = { id, nickname: nick, balance: START, issuedAt: now, settled: false, settledAt: null, final: null };
        db.wallets.push(w); tx(id, 'entry', '발급', START, START, nick); r = { ok: true, wallet: w }; break;
      }
      case 'bet': {
        const w = W(id), amt = Math.round(+p.amount);
        if (!BOOTHS.includes(p.booth)) return err('BAD_BOOTH', '알 수 없는 부스예요.');
        if (!(amt > 0)) return err('BAD_AMOUNT', '베팅 금액을 확인해 주세요.');
        if (!w) return err('NO_WALLET', id + '번 지갑이 없어요.');
        if (w.settled) return err('SETTLED', '이미 최종 정산을 마친 카드예요.');
        const mine = db.plays.filter(x => x.id === id && x.booth === p.booth), lim = LIMITS[p.booth] || 1;
        if (mine.some(x => x.status === '진행중')) return err('PENDING_PLAY', '이 카드로 진행 중인 게임이 아직 끝나지 않았어요.');
        if (mine.length >= lim) return err('ALREADY_PLAYED', lim === 1 ? '이미 이 게임에 참여한 카드예요.' : '이 게임은 ' + lim + '번까지 참여할 수 있어요. 이미 다 참여했어요.');
        if (amt > w.balance) return err('NO_MONEY', '잔액이 부족해요. 현재 잔액: ' + w.balance.toLocaleString() + '원', { balance: w.balance });
        w.balance -= amt; const playId = p.booth + '-' + id + '-' + now;
        db.plays.push({ id, booth: p.booth, status: '진행중', bet: amt, pay: null, playId }); tx(id, p.booth, '베팅', -amt, w.balance, '', playId);
        r = { ok: true, balance: w.balance, playId, nickname: w.nickname }; break;
      }
      case 'raise': {
        const pl = db.plays.find(x => x.id === id && x.playId === p.playId); if (!pl || pl.status !== '진행중') return err('NO_PLAY', '진행 중인 게임을 찾을 수 없어요.');
        const w = W(id), amt = Math.round(+p.amount); if (!(amt > 0)) return err('BAD_AMOUNT', '금액을 확인해 주세요.');
        if (amt > w.balance) return err('NO_MONEY', '잔액이 부족해요. 현재 잔액: ' + w.balance.toLocaleString() + '원', { balance: w.balance });
        w.balance -= amt; pl.bet += amt; tx(id, pl.booth, '추가베팅', -amt, w.balance, p.memo, p.playId); r = { ok: true, balance: w.balance, totalBet: pl.bet }; break;
      }
      case 'payout': {
        const pl = db.plays.find(x => x.id === id && x.playId === p.playId); if (!pl) return err('NO_PLAY', '진행 중인 게임을 찾을 수 없어요.');
        const w = W(id); if (pl.status === '완료') return { ok: true, balance: w.balance, already: true };
        const amt = Math.round(+p.amount); w.balance += amt; pl.status = '완료'; pl.pay = amt; tx(id, pl.booth, '지급', amt, w.balance, p.memo, p.playId);
        r = { ok: true, balance: w.balance }; break;
      }
      case 'settle': {
        const w = W(id); if (!w) return err('NO_WALLET', id + '번 지갑이 없어요.');
        if (w.settled) return err('SETTLED', '이미 정산한 카드예요. 최종 금액: ' + w.final.toLocaleString() + '원', { final: w.final });
        const pend = db.plays.filter(x => x.id === id && x.status === '진행중');
        if (pend.length) return err('PENDING', '아직 끝나지 않은 게임이 있어요: ' + pend.map(x => x.booth).join(', '));
        w.settled = true; w.settledAt = now; w.final = w.balance; tx(id, 'exit', '정산', 0, w.balance, '');
        const s = db.wallets.filter(x => x.settled);
        r = { ok: true, final: w.final, nickname: w.nickname, rank: s.filter(x => x.id !== id && x.final >= w.final).length + 1, total: s.length }; break;
      }
      case 'stats': {
        const booths = {}; BOOTHS.forEach(b => booths[b] = { plays: 0, bet: 0, pay: 0, pending: 0 });
        db.plays.forEach(x => { const b = booths[x.booth]; b.plays++; b.bet += x.bet; b.pay += x.pay || 0; if (x.status === '진행중') b.pending++; });
        return { ok: true, issued: db.wallets.length, settled: db.wallets.filter(w => w.settled).length, circulating: db.wallets.filter(w => !w.settled).reduce((s, w) => s + w.balance, 0), booths };
      }
      case 'history': {
        const w = W(id); if (!w) return err('NO_WALLET', id + '번 지갑이 없어요.');
        return { ok: true, wallet: w, tx: db.tx.filter(x => x.id === id), plays: db.plays.filter(x => x.id === id) };
      }
      case 'adjust': {
        const w = W(id), d = Math.round(+p.delta); if (!w) return err('NO_WALLET', id + '번 지갑이 없어요.');
        if (!d) return err('BAD_AMOUNT', '조정 금액을 확인해 주세요.'); if (w.balance + d < 0) return err('NEGATIVE', '잔액이 0원 아래로 내려갈 수 없어요.');
        w.balance += d; if (w.settled) w.final = w.balance; tx(id, 'admin', '조정', d, w.balance, p.memo || '관리자 조정'); r = { ok: true, balance: w.balance }; break;
      }
      case 'unsettle': {
        const w = W(id); if (!w) return err('NO_WALLET', id + '번 지갑이 없어요.');
        w.settled = false; w.settledAt = null; w.final = null; tx(id, 'admin', '정산취소', 0, w.balance, ''); r = { ok: true }; break;
      }
      case 'resetPlay': {
        const w = W(id); const list = db.plays.filter(x => x.id === id && x.booth === p.booth); if (!list.length) return err('NO_PLAY', '해당 부스 참여 기록이 없어요.');
        const refund = list.filter(x => x.status === '진행중').reduce((s, x) => s + x.bet, 0);
        db.plays = db.plays.filter(x => !(x.id === id && x.booth === p.booth)); w.balance += refund; tx(id, p.booth, '참여기록삭제', refund, w.balance, '');
        r = { ok: true, refund, balance: w.balance }; break;
      }
      case 'investGet': {
        const w = W(id); if (!w) return err('NO_WALLET', id + '번 지갑이 없어요. 입구에서 먼저 발급받아야 해요.');
        const v = db.invest.find(x => x.id === id); return { ok: true, nickname: w.nickname, vote: v ? { alloc: v.alloc, t: v.t } : null, revealed: db.inv.revealed };
      }
      case 'invest': {
        const w = W(id); if (!w) return err('NO_WALLET', id + '번 지갑이 없어요.');
        if (db.inv.revealed) return err('CLOSED', '결과가 이미 공개돼서 투자를 받을 수 없어요.');
        if (db.invest.some(x => x.id === id)) return err('ALREADY_PLAYED', '이미 모의투자에 참여한 카드예요.');
        const a = p.alloc || {}, clean = {}; let sum = 0;
        for (const k in a) { const v = Math.round(+a[k]); if (!(v >= 0) || v % STEP) return err('BAD_ALLOC', '투자 금액이 올바르지 않아요.'); if (v > IMAX) return err('BAD_ALLOC', '한 상품에는 최대 700,000원까지 담을 수 있어요.'); if (v) clean[k] = v; sum += v; }
        if (sum !== BUDGET) return err('BAD_ALLOC', '투자금 1,000,000원을 모두 나눠 담아야 해요.');
        const pred = Math.round(+p.predict); if (!isFinite(pred) || pred < 0 || pred > 1000) return err('BAD_PREDICT', '예측 수익률은 0 ~ 1000% 사이로 입력해 주세요.');
        db.invest.push({ id, nickname: w.nickname, alloc: clean, t: now, predict: pred }); r = { ok: true }; break;
      }
      case 'investReveal': {
        const R = p.returns || {}; for (const k in R) { const v = +R[k]; if (!isFinite(v) || v < -100 || v > 1000) return err('BAD', '수익률은 -100% ~ 1000% 사이로 입력해 주세요.'); }
        db.inv = { revealed: true, returns: R }; r = { ok: true }; break;
      }
      case 'cardTokens': { const from = Math.max(0, Math.floor(+p.from || 0)), n = Math.min(1000, Math.max(1, Math.floor(+p.count || 1))); return { ok: true, list: Array.from({ length: n }, (_, i) => ({ id: norm(from + i), k: token(norm(from + i)) })) }; }
      case 'investHide': db.inv.revealed = false; r = { ok: true }; break;
      case 'investReset': db.invest = []; db.inv = { revealed: false, returns: null }; r = { ok: true }; break;
      default: return err('UNKNOWN', '알 수 없는 요청이에요: ' + action);
    }
    save(db); return r;
  };
})();
