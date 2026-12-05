/* 블랙잭: 카드 확인 → 베팅 → 1판 (보험 가입·손절매·추가 투자) → 결과와 '합리적 선택' 비교
   규칙: 6벌 덱, 딜러는 16 이하 히트·17 이상 스탠드, 블랙잭 ×2.5, 보험 2:1, 손절매(서렌더) 절반 회수, 스플릿 없음 */
(() => {
  const { $, esc, won, digits, sign, store, api, msg } = F;
  const BOOTH = 'blackjack';
  const DEF = { min: 5000, max: 100000 };
  let cfg = Object.assign({}, DEF, store.get('bj_cfg', {}));
  const SUITS = ['♠', '♥', '♦', '♣'], RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const LABEL = { hit: '한 장 더', stand: '멈춤', double: '추가 투자', surrender: '손절매', insure: '보험 가입', noinsure: '보험 안 함' };
  const SUB = { hit: '히트 · 카드 1장 더 받기', stand: '스탠드 · 지금 점수로 승부', double: '더블다운 · 2배 걸고 1장만', surrender: '서렌더 · 절반 돌려받고 포기', insure: '인슈어런스 · 딜러 블랙잭 대비', noinsure: '그냥 진행해요' };
  const STEPS = ['카드 확인', '베팅', '카드 대결', '결과'];

  /* ---------- 카드 ---------- */
  function newShoe() {
    const s = [];
    for (let d = 0; d < 6; d++) for (const su of SUITS) for (const r of RANKS) s.push({ r, s: su });
    for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1));[s[i], s[j]] = [s[j], s[i]]; }
    return s;
  }
  function rand() { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; }
  const cv = c => c.r === 'A' ? 11 : ['J', 'Q', 'K'].includes(c.r) ? 10 : +c.r;
  function value(hand) {
    let t = 0, aces = 0;
    hand.forEach(c => { t += cv(c); if (c.r === 'A') aces++; });
    while (t > 21 && aces) { t -= 10; aces--; }
    return { t, soft: aces > 0 && t <= 21 };
  }
  const isBJ = h => h.length === 2 && value(h).t === 21;
  const upVal = c => cv(c);

  /* ---------- 기본 전략 (6벌, 딜러 17 스탠드, 아무 두 장 더블다운, 늦은 서렌더, 스플릿 없음) ---------- */
  function best(hand, up, first) {
    const { t, soft } = value(hand), u = upVal(up);
    const dbl = first, sur = first;
    if (!soft) {
      if (sur && ((t === 16 && u >= 9) || (t === 15 && u === 10))) return 'surrender';
      if (t >= 17) return 'stand';
      if (t >= 13) return u <= 6 ? 'stand' : 'hit';
      if (t === 12) return u >= 4 && u <= 6 ? 'stand' : 'hit';
      if (t === 11) return u <= 10 ? (dbl ? 'double' : 'hit') : 'hit';
      if (t === 10) return u <= 9 ? (dbl ? 'double' : 'hit') : 'hit';
      if (t === 9) return u >= 3 && u <= 6 ? (dbl ? 'double' : 'hit') : 'hit';
      return 'hit';
    }
    if (t >= 19) return 'stand';
    if (t === 18) { if (u >= 3 && u <= 6) return dbl ? 'double' : 'stand'; return u <= 8 ? 'stand' : 'hit'; }
    if (t === 17) return u >= 3 && u <= 6 && dbl ? 'double' : 'hit';
    if (t >= 15) return u >= 4 && u <= 6 && dbl ? 'double' : 'hit';
    if (t >= 13) return u >= 5 && u <= 6 && dbl ? 'double' : 'hit';
    return 'hit';
  }

  /* ---------- 화면 조각 ---------- */
  const red = c => c.s === '♥' || c.s === '♦';
  const cardHtml = (c, hidden, i) => hidden ? `<div class="pc back" style="--i:${i}"></div>`
    : `<div class="pc ${red(c) ? 'red' : ''}" style="--i:${i}"><span>${c.r}<br>${c.s}</span><b>${c.s}</b><span class="rot">${c.r}<br>${c.s}</span></div>`;
  const handTotal = (h, hide) => { if (hide) return '?'; const v = value(h); return v.t > 21 ? `${v.t} 버스트` : (v.soft && v.t < 21 ? `${v.t - 10} 또는 ${v.t}` : String(v.t)); };

  let G = null, W = null, card = null;
  const render = h => { $('#bjBoard').innerHTML = h };

  function table(note, step = 2) {
    const hide = !G.reveal;
    return `${F.flow(STEPS, step)}<div class="betbar"><span>${esc(W.nickname)} · ${esc(W.id)}번</span><span>베팅 ${won(G.bet)}원${G.ins ? ` · 보험 ${won(G.ins)}원` : ''}</span></div>
    <div class="felt">
      <div class="hand"><div class="who">딜러 <b>${handTotal(G.dealer, hide)}</b></div><div class="cards">${G.dealer.map((c, i) => cardHtml(c, hide && i === 1, i)).join('')}</div></div>
      <div class="hand"><div class="who">나 (${esc(W.nickname)}) <b>${handTotal(G.player)}</b></div><div class="cards">${G.player.map((c, i) => cardHtml(c, false, i)).join('')}</div></div>
      <p class="fmsg">${note || ''}</p>
    </div>
    <div class="legend"><span><b>A</b> = 1 또는 11</span><span><b>J · Q · K</b> = 10</span><span>21을 넘으면 <b>버스트</b>(패배)</span><span>딜러는 <b>17 이상</b>이면 멈춰요</span></div>`;
  }
  const actBtn = (k, cls = '', dis = false) => `<button class="btn ${cls}" data-act="${k}" ${dis ? 'disabled' : ''}>${LABEL[k]}${SUB[k] ? `<small>${SUB[k]}</small>` : ''}</button>`;

  /* ---------- 미지급 복구 ---------- */
  function paintBanner() {
    if (F.current !== 'blackjack') return;
    const un = store.get('bj_unsent', []);
    $('#banner').innerHTML = un.length ? `<div class="banner"><span>지갑에 아직 넣지 못한 금액 ${un.length}건: ${un.map(u => `${esc(u.id)}번 ${won(u.amount)}원`).join(', ')}</span><button class="btn" id="bjUnsent">다시 보내기</button></div>` : '';
    if (un.length) $('#bjUnsent').onclick = async () => {
      const left = []; for (const u of un) { const r = await api('payout', u); if (!r.ok && r.code !== 'NO_PLAY') left.push(u); }
      store.set('bj_unsent', left); paintBanner();
    };
  }

  /* ---------- 1. 카드 확인 ---------- */
  function intro(note) {
    G = null; W = null;
    const act = store.get('bj_active', null);
    const lim = F.state.limits[BOOTH] || 1;
    render(`<div class="stage"><div>
      ${F.flow(STEPS, 0)}
      <div class="kicker">게임 3 · 확률과 위험 · 한 사람당 ${lim}번</div>
      <h2 class="big">21을 넘기지 말고 딜러를 이겨라</h2>
      ${F.howto([
        ['21에 가까우면 승리', '카드 숫자 합이 21에 더 가까운 쪽이 이겨요. 21을 넘으면 바로 패배(버스트)!'],
        ['카드 점수', 'A는 1 또는 11, J·Q·K는 10, 나머지는 적힌 숫자 그대로예요.'],
        ['한 장 더? 멈춤?', '카드를 더 받을지, 지금 점수로 승부할지 골라요.'],
        ['딜러 규칙', '딜러는 16 이하면 무조건 한 장 더, 17 이상이면 멈춰요.']])}
      <ul class="odds"><li><b>×2</b>이기면</li><li><b>×2.5</b>블랙잭</li><li><b>×1</b>비기면</li><li><b>×0.5</b>손절매</li></ul>
      ${act ? `<div class="banner" style="margin:0 0 14px"><span>끝나지 않은 게임: ${esc(act.id)}번 ${esc(act.nickname)} · 걸린 돈 ${won(act.total)}원</span><button class="btn ghost" id="bjRefund">걸린 돈 돌려주기</button></div>` : ''}
      ${F.todo('운영진에게 <em>참가 카드</em>를 보여 주세요. QR을 찍으면 시작돼요.')}
      <div class="cardin" data-card="blackjack"></div>
      <div id="bjMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>
    </div><div class="felt idle"><div class="cards">${cardHtml({ r: 'A', s: '♠' }, false, 0)}${cardHtml({ r: 'K', s: '♥' }, false, 1)}</div><p class="fmsg">블랙잭이면 2.5배!</p></div></div>`);
    card = F.cardInput('blackjack', lookup);
    card.focus();
    if (act) $('#bjRefund').onclick = async e => {
      e.target.disabled = true;
      const r = await api('payout', { id: act.id, playId: act.playId, amount: act.total, memo: '게임 중단 · 걸린 돈 환불' });
      if (r.ok || r.code === 'NO_PLAY') { store.del('bj_active'); intro(`${act.id}번에 ${won(act.total)}원을 돌려줬어요.`); } else { e.target.disabled = false; msg($('#bjMsg'), 'err', r.msg); }
    };
  }

  async function lookup(id) {
    msg($('#bjMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('wallet', { id });
    if (!r.ok) { msg($('#bjMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    const w = r.wallet, left = F.playsLeft(BOOTH, r.played);
    if (w.settled) { msg($('#bjMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 최종 정산을 마쳤어요.`); card.clear(); return; }
    if (r.pending.some(p => p.booth === BOOTH)) { msg($('#bjMsg'), 'err', `${w.id}번 카드로 진행 중인 블랙잭이 있어요. 관리 화면에서 확인해 주세요.`); card.clear(); return; }
    if (left <= 0) { msg($('#bjMsg'), 'err', `${w.id}번 ${w.nickname} 님은 블랙잭을 ${F.state.limits[BOOTH]}번 모두 했어요. 다른 게임을 즐겨 주세요!`); card.clear(); return; }
    if (w.balance < cfg.min) { msg($('#bjMsg'), 'err', `잔액이 ${won(w.balance)}원이라 최소 베팅(${won(cfg.min)}원)보다 적어요.`); card.clear(); return; }
    W = w; W.left = left; betScreen();
  }

  /* ---------- 2. 베팅 ---------- */
  function betScreen() {
    const max = Math.floor(Math.min(cfg.max, W.balance) / 1000) * 1000;
    const presets = [5000, 10000, 20000, 30000, 50000, 100000].filter(v => v >= cfg.min && v <= max);
    let bet = 0;
    render(`<div class="stage"><div>
      ${F.flow(STEPS, 1)}
      <div class="kicker">블랙잭 · 남은 기회 ${W.left}번</div>
      <div class="wal"><span><b>${esc(W.nickname)}</b> <span class="muted">${esc(W.id)}번 · 내 돈</span></span><span class="bal">${won(W.balance)}원</span></div>
      ${F.todo('칩을 눌러 <em>걸 금액</em>을 고르고 <em>베팅하고 카드 받기</em>를 누르세요.')}
      ${F.coins(presets, max > (presets[presets.length - 1] || 0) ? max : 0)}
      <p class="muted" style="margin-top:0">게임 중에 <b>추가 투자</b>나 <b>보험 가입</b>을 하려면 지갑에 돈이 조금 남아 있어야 해요.</p>
      <div class="money"><input id="bjBv" inputmode="numeric" autocomplete="off" placeholder="직접 입력" aria-label="베팅 금액"><span>원</span></div>
      <p class="muted" id="bjBmsg">${won(cfg.min)}원 ~ ${won(max)}원 · 1,000원 단위</p>
      <div id="bjErr"></div>
      <div class="btns"><button class="btn red" id="bjGo" disabled>베팅하고 카드 받기</button><button class="btn ghost" id="bjCancel">취소</button></div>
    </div><div class="felt idle"><div class="cards">${cardHtml(null, true, 0)}${cardHtml(null, true, 1)}</div></div></div>`);
    const bv = $('#bjBv'), go = $('#bjGo'), chips = document.querySelectorAll('#bjBoard .chip');
    const set = v => { bet = v; const ok = v >= cfg.min && v <= max && v % 1000 === 0; go.disabled = !ok;
      $('#bjBmsg').textContent = v && !ok ? `${won(cfg.min)}원 ~ ${won(max)}원 사이, 1,000원 단위로 입력해 주세요.` : `${won(cfg.min)}원 ~ ${won(max)}원 · 1,000원 단위`;
      chips.forEach(c => c.setAttribute('aria-pressed', +c.dataset.b === v)) };
    chips.forEach(c => c.onclick = () => { bv.value = won(+c.dataset.b); set(+c.dataset.b); kp.classList.add('hide') });
    bv.oninput = () => { const d = digits(bv.value); bv.value = d ? won(d) : ''; set(d) };
    const kp = F.numpad(bv, { money: true, maxLen: 9, compact: true }); kp.classList.add('hide');
    bv.addEventListener('focus', () => kp.classList.remove('hide'));
    bv.addEventListener('click', () => kp.classList.remove('hide'));
    $('#bjCancel').onclick = () => intro();
    go.onclick = async () => {
      go.disabled = true; msg($('#bjErr'), 'wait', '지갑에서 베팅금을 빼는 중…');
      const r = await api('bet', { id: W.id, booth: BOOTH, amount: bet });
      if (!r.ok) { msg($('#bjErr'), 'err', r.msg); go.disabled = false; return; }
      W.balance = r.balance;
      store.set('bj_active', { id: W.id, nickname: W.nickname, playId: r.playId, total: bet });
      deal(bet, r.playId);
    };
  }

  /* ---------- 3. 게임 ---------- */
  function deal(bet, playId) {
    const shoe = window.__bjDeck ? window.__bjDeck.slice() : newShoe(); // __bjDeck: 테스트용 고정 덱
    G = { shoe, bet, playId, ins: 0, player: [shoe.pop()], dealer: [shoe.pop()], reveal: false, first: true, log: [], doubled: false, surrendered: false };
    G.player.push(shoe.pop()); G.dealer.push(shoe.pop());
    const up = G.dealer[0];
    if (up.r === 'A' && !isBJ(G.player)) { insurancePhase(); return; }
    afterInsurance();
  }
  function insurancePhase() {
    const half = Math.floor(G.bet / 2);
    const can = W.balance >= half;
    render(`${table('딜러가 A를 보여 줬어요. 딜러가 블랙잭이면 베팅금을 잃어요.')}
      <div class="decide">${F.todo('딜러가 <em>A</em>를 보여 줬어요. <em>보험에 가입할지</em> 골라요.')}<p>보험료 ${won(half)}원을 내면, 딜러가 블랙잭일 때 보험금 ${won(half * 3)}원을 받아요. 아니면 보험료는 사라져요.</p>
      <div class="btns">${actBtn('insure', 'red', !can)}${actBtn('noinsure')}</div>${can ? '' : '<p class="muted">지갑 잔액이 보험료보다 적어 가입할 수 없어요.</p>'}<div id="bjActMsg"></div></div>`);
    bind(async k => {
      G.log.push({ kind: 'ins', choice: k, best: 'noinsure', sit: '딜러가 A를 보여 줌' });
      if (k === 'insure') {
        const r = await raise(half, '보험 가입'); if (!r) { G.log.pop(); return; }
        G.ins = half;
      }
      afterInsurance();
    });
  }
  function afterInsurance() {
    const dBJ = isBJ(G.dealer), pBJ = isBJ(G.player), upTen = upVal(G.dealer[0]) >= 10;
    if (dBJ && (upTen || G.dealer[0].r === 'A')) return resolve(pBJ ? '둘 다 블랙잭이에요. 비겼어요.' : '딜러가 블랙잭이에요.');
    if (pBJ) return resolve('블랙잭! 2.5배를 받아요.');
    playPhase();
  }
  function playPhase(note) {
    const v = value(G.player);
    const canDbl = G.first && W.balance >= G.bet;
    render(`${table(note || '')}
      <div class="decide">${F.todo(`지금 내 점수는 <em>${esc(handTotal(G.player))}</em>. ${G.first ? '아래 버튼 중 하나를 골라요.' : '<em>한 장 더</em> 받을까요, <em>멈출까요</em>?'}`)}
      <div class="btns acts">${actBtn('hit', 'red')}${actBtn('stand')}${G.first ? actBtn('double', '', !canDbl) + actBtn('surrender', 'ghost') : ''}</div>
      ${G.first && !canDbl ? `<p class="muted">추가 투자는 베팅금(${won(G.bet)}원)만큼 지갑에 더 있어야 해서 지금은 할 수 없어요.</p>` : ''}<div id="bjActMsg"></div></div>`);
    bind(async k => {
      const sit = `내 카드 ${handTotal(G.player)} · 딜러 공개 카드 ${G.dealer[0].r}`;
      G.log.push({ kind: 'play', choice: k, best: best(G.player, G.dealer[0], G.first), sit });
      if (k === 'hit') {
        G.player.push(G.shoe.pop()); G.first = false;
        const t = value(G.player).t;
        if (t > 21) return resolve('21을 넘었어요. 버스트!');
        if (t === 21) return dealerPlay('21이에요! 딜러 차례예요.');
        return playPhase();
      }
      if (k === 'stand') return dealerPlay();
      if (k === 'double') {
        const r = await raise(G.bet, '추가 투자'); if (!r) { G.log.pop(); return; }
        G.bet *= 2; G.doubled = true; G.player.push(G.shoe.pop()); G.first = false;
        if (value(G.player).t > 21) return resolve('추가 투자 후 21을 넘었어요. 버스트!');
        return dealerPlay('추가 투자로 카드 한 장을 받았어요. 딜러 차례예요.');
      }
      if (k === 'surrender') { G.surrendered = true; return resolve('손절매했어요. 베팅금 절반을 돌려받아요.'); }
    });
    void v;
  }
  function bind(fn) {
    document.querySelectorAll('#bjBoard [data-act]').forEach(b => b.onclick = async () => {
      document.querySelectorAll('#bjBoard [data-act]').forEach(x => x.disabled = true);
      await fn(b.dataset.act);
      document.querySelectorAll('#bjBoard [data-act]').forEach(x => { if (document.body.contains(x)) x.disabled = false; });
    });
  }
  async function raise(amount, memo) {
    msg($('#bjActMsg'), 'wait', `${memo}: 지갑에서 ${won(amount)}원을 빼는 중…`);
    const r = await api('raise', { id: W.id, playId: G.playId, amount, memo });
    if (!r.ok) { msg($('#bjActMsg'), 'err', r.msg); return null; }
    W.balance = r.balance;
    store.set('bj_active', { id: W.id, nickname: W.nickname, playId: G.playId, total: r.totalBet });
    return r;
  }
  const wait = ms => new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms));
  async function dealerPlay(note) {
    G.reveal = true;
    render(table(note || '딜러가 카드를 공개해요.'));
    await wait(800);
    while (value(G.dealer).t < 17) {
      G.dealer.push(G.shoe.pop());
      render(table('딜러가 한 장 더 받아요.'));
      await wait(800);
    }
    const d = value(G.dealer).t, p = value(G.player).t;
    resolve(d > 21 ? '딜러가 21을 넘었어요. 승리!' : p > d ? `${p} 대 ${d}, 승리!` : p === d ? `${p} 대 ${d}, 비겼어요.` : `${p} 대 ${d}, 딜러가 이겼어요.`);
  }

  /* ---------- 4. 결과 ---------- */
  function payoutOf() {
    const p = value(G.player).t, d = value(G.dealer).t, pBJ = isBJ(G.player) && !G.doubled, dBJ = isBJ(G.dealer);
    let main, outcome;
    if (G.surrendered) { main = Math.floor(G.bet / 2); outcome = '손절매'; }
    else if (p > 21) { main = 0; outcome = '버스트'; }
    else if (pBJ && dBJ) { main = G.bet; outcome = '무승부'; }
    else if (pBJ) { main = Math.floor(G.bet * 2.5); outcome = '블랙잭'; }
    else if (dBJ) { main = 0; outcome = '딜러 블랙잭'; }
    else if (d > 21 || p > d) { main = G.bet * 2; outcome = '승리'; }
    else if (p === d) { main = G.bet; outcome = '무승부'; }
    else { main = 0; outcome = '패배'; }
    const insPay = G.ins && dBJ ? G.ins * 3 : 0;
    return { main, insPay, total: main + insPay, outcome, staked: G.bet + G.ins };
  }
  async function resolve(note) {
    G.reveal = true;
    const P = payoutOf(), net = P.total - P.staked;
    const memo = `${P.outcome}${G.doubled ? ' · 추가 투자' : ''}${G.ins ? ' · 보험' : ''}`;
    const log = store.get('bj_log', []); log.unshift({ id: W.id, n: W.nickname, bet: P.staked, pay: P.total, o: P.outcome, t: Date.now() }); store.set('bj_log', log.slice(0, 500));
    drawLog();
    const good = G.log.filter(x => x.choice === x.best).length;
    render(`${table(note, 3)}
    <div class="payout"><div class="lab">${esc(P.outcome)} · 지갑에 들어갈 돈</div><div class="amt">${won(P.total)}원</div>
      <p>건 돈 ${won(P.staked)}원${G.ins ? ` (보험료 ${won(G.ins)}원 포함)` : ''} · 손익 <b>${sign(net)}원</b>${P.insPay ? ` · 보험금 ${won(P.insPay)}원` : ''}</p><p id="bjPay"><span class="spinner"></span>지갑에 넣는 중…</p></div>
    ${G.log.length ? `<h3 style="font-size:22px;margin:4px 0 8px">내 선택은 합리적이었을까?</h3>
    <div class="scroll"><table><thead><tr><th>상황</th><th>내 선택</th><th>기본 전략</th><th></th></tr></thead><tbody>
    ${G.log.map(x => `<tr><td>${esc(x.sit)}</td><td>${LABEL[x.choice]}</td><td>${LABEL[x.best]}</td><td class="${x.choice === x.best ? 'okc' : 'badc'}">${x.choice === x.best ? '같음' : '다름'}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="muted">기본 전략: 수학자들이 계산한, 장기적으로 가장 덜 잃는 선택이에요. ${G.log.length}번 중 ${good}번 같았어요. 기본 전략대로 해도 질 수 있고, 다르게 해도 이길 수 있어요. 한 판의 결과는 운이지만 선택의 질은 따로 따져 볼 수 있어요.</p>` : '<p class="muted">이번 판은 고를 기회 없이 바로 끝났어요.</p>'}
    <div class="explain"><h3>카지노는 왜 항상 돈을 벌까?</h3>
    <p><b>하우스 엣지:</b> 블랙잭은 내가 먼저 움직여요. 그래서 나와 딜러가 둘 다 21을 넘어도 내가 먼저 졌으니 딜러가 이겨요. 이 작은 차이 때문에 기본 전략대로 완벽하게 해도 평균적으로 건 돈의 약 0.5%를 잃고, 감으로 하면 더 많이 잃어요.</p>
    <p><b>기대값과 대수의 법칙:</b> 한 판은 이길 수도 있지만, 여러 판을 할수록 결과는 평균(조금씩 손해)에 가까워져요. 카지노는 수많은 판을 하니까 확실히 돈을 벌어요.</p>
    ${G.log.some(x => x.kind === 'ins') ? '<p><b>보험:</b> 이 게임의 보험은 확률상 손해예요. 실제 보험회사도 보험료가 평균 보험금보다 크게 설계돼 있어요. 그래도 사람들은 큰 손실을 피하려고 보험에 들어요. 이것이 <b>위험 회피</b>예요.</p>' : ''}</div>
    <div class="btns" style="margin-top:18px"><button class="btn red" id="bjAgain" disabled>다음 참가자</button></div>`);
    const req = { id: W.id, playId: G.playId, amount: P.total, memo };
    const r = await api('payout', req);
    store.del('bj_active');
    if (r.ok) $('#bjPay').textContent = `입금 완료 · 현재 잔액 ${won(r.balance)}원 · 남은 블랙잭 기회 ${Math.max(0, W.left - 1)}번`;
    else { const un = store.get('bj_unsent', []); un.push(req); store.set('bj_unsent', un); $('#bjPay').textContent = `아직 지갑에 넣지 못했어요 (${r.msg}). 위쪽 안내에서 다시 보낼 수 있어요.`; paintBanner(); }
    $('#bjAgain').disabled = false; $('#bjAgain').onclick = () => intro(); $('#bjAgain').focus();
  }

  function drawLog() {
    const log = store.get('bj_log', []);
    const tb = log.reduce((s, x) => s + x.bet, 0), tp = log.reduce((s, x) => s + x.pay, 0), bal = tb - tp;
    $('#bjSum').innerHTML = `<div><small>진행한 판</small><b>${log.length}판</b></div><div><small>부스 손익</small><b class="${bal >= 0 ? 'okc' : 'badc'}">${sign(bal)}</b></div>
    <div><small>받은 돈</small><b>${won(tb)}</b></div><div><small>돌려준 돈</small><b>${won(tp)}</b></div>`;
    $('#bjLog').innerHTML = log.length ? log.slice(0, 30).map(x => { const d = x.pay - x.bet; return `<li><span class="n">${esc(x.id)}번 ${esc(x.n)}</span><span class="s ${d >= 0 ? 'okc' : 'badc'}">${sign(d)}</span><small><span>${F.fmtTime(x.t)} · ${esc(x.o)} · 건 돈 ${won(x.bet)}</span></small></li>` }).join('') : '<li class="muted" style="display:block">아직 진행한 판이 없어요.</li>';
  }

  F.views.blackjack = {
    init() {},
    show() { paintBanner(); drawLog(); if (!G) intro(); },
    settings: {
      fill(def) { const a = def ? DEF : cfg; $('#sBjMin').value = won(a.min); $('#sBjMax').value = won(a.max); },
      save() {
        const mn = digits($('#sBjMin').value), mx = digits($('#sBjMax').value);
        if (!mn || mx < mn) return '최대 베팅이 최소 베팅보다 커야 해요.';
        cfg = { min: mn, max: mx }; store.set('bj_cfg', cfg); if (!G) intro();
        return '저장했어요. 다음 참가자부터 적용돼요.';
      }
    },
    _test: { best, value, isBJ }
  };
})();
