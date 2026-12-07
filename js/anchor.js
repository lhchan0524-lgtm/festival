/* 앵커 게임: 카드 확인 → 베팅(지갑에서 차감) → 3문제 → 배당(지갑에 입금) */
(() => {
  const { $, esc, won, digits, sign, store, api, msg } = F;
  const BOOTH = 'anchor';
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0;[a[i], a[j]] = [a[j], a[i]] } return a };
  const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

  const DEF = { min: 5000, max: 100000, rounds: 3, qty: true, basket: true, odds: `5, 3\n10, 2\n20, 1.5\n30, 1\n45, 0.5`, items: window.ANCHOR_ITEMS };
  let cfg = Object.assign({}, DEF, store.get('anc_cfg_w', {}));
  const parseItems = t => t.split('\n').map(l => l.split(',').map(s => s.trim())).filter(a => a[0] && +a[1] > 0).map(a => ({ name: a[0], price: +a[1], desc: a.slice(2).join(', ') }));
  const parseOdds = t => t.split('\n').map(l => l.split(',').map(s => +s.trim())).filter(a => a.length >= 2 && a[0] > 0 && a[1] >= 0).map(a => ({ err: a[0], x: a[1] })).sort((a, b) => a.err - b.err);
  const multOf = p => { const o = parseOdds(cfg.odds).find(o => p <= o.err); return o ? o.x : 0 };
  const nice = n => { const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.max(10, Math.round(n / p) * p) };
  const makeAnchor = price => { const high = Math.random() < .5; const f = high ? 1.8 + Math.random() * 2.2 : .25 + Math.random() * .3; return { v: nice(price * f), high } };

  function pickFresh(items, n, used) {
    const recent = store.get('anc_recent', []);
    const pool = items.filter(it => !used.has(it.name));
    const fresh = pool.filter(it => !recent.includes(it.name));
    const out = shuffle(fresh.length >= n ? fresh : pool.length >= n ? pool : items).slice(0, n);
    out.forEach(it => used.add(it.name));
    store.set('anc_recent', [...out.map(it => it.name), ...recent].slice(0, Math.max(6, Math.floor(items.length * .6))));
    return out;
  }
  function makeQuestion(items, used) {
    const r = Math.random(); let kind = 'single';
    if (cfg.basket && items.length >= 2 && r < .35) kind = 'basket'; else if (cfg.qty && r < .7) kind = 'qty';
    if (kind === 'basket') { const ps = pickFresh(items, 2, used).map(it => Object.assign({}, it, { q: ri(1, 3) })); return { kind: '장바구니', parts: ps, price: ps.reduce((s, p) => s + p.price * p.q, 0), desc: '모두 합한 가격은?' }; }
    const it = pickFresh(items, 1, used)[0]; const q = kind === 'qty' ? ri(2, 6) : 1;
    return { kind: q > 1 ? '수량' : '단품', parts: [Object.assign({}, it, { q })], price: it.price * q, desc: it.desc };
  }
  const qName = Q => Q.parts.map(p => p.name + (p.q > 1 ? ` × ${p.q}` : '')).join(' + ');

  let G = null, W = null, card = null;
  const STEPS = ['카드 확인', '베팅', '가격 맞히기', '결과'];
  const render = h => { $('#board').innerHTML = h };
  /* 오른쪽(세로 패드에서는 위쪽) 숫자 카드: 앵커 숫자와 이번 문제 */
  const qcard = (Q, num) => `<div class="qcard"><div class="qlab">앵커 숫자</div><div class="reel"><div class="num${num === '?' ? ' dim' : ''}" id="anum">${num}</div></div>
<div class="qitem"><span class="tag">${esc(Q.kind)}</span><b>${esc(qName(Q))}</b>${Q.desc ? `<span>${esc(Q.desc)}</span>` : ''}</div></div>`;
  /* 배당표: 평균 오차별로 건 돈의 몇 배를 돌려받는지 */
  const oddsPanel = () => `<aside class="panel"><h3>돌려받는 금액</h3><p>문제들의 평균 오차에 따라 건 돈의 몇 배를 돌려받아요.</p>
<ul class="odds">${parseOdds(cfg.odds).map(o => `<li><span>오차 ${o.err}% 이하</span><b>${o.x}배</b></li>`).join('')}<li><span>그보다 크면</span><b>0배</b></li></ul></aside>`;

  /* ---------- 미지급 복구 ---------- */
  function paintBanner() {
    const un = store.get('anc_unsent', []);
    const b = $('#banner');
    if (F.current !== 'anchor' || !un.length) { if (F.current === 'anchor') b.innerHTML = ''; return; }
    b.innerHTML = `<div class="banner"><span>지갑에 아직 넣지 못한 돈이 ${un.length}건 있어요: ${un.map(u => `${esc(u.id)}번 ${won(u.amount)}원`).join(', ')}</span><button class="btn" id="unsentGo">다시 보내기</button></div>`;
    $('#unsentGo').onclick = retryUnsent;
  }
  async function retryUnsent() {
    const un = store.get('anc_unsent', []), left = [];
    for (const u of un) { const r = await api('payout', u); if (!r.ok && r.code !== 'NO_PLAY') left.push(u); }
    store.set('anc_unsent', left); paintBanner();
  }

  /* ---------- 1. 카드 확인 ---------- */
  function intro(note) {
    G = null; W = null;
    const act = store.get('anc_active', null);
    render(`${F.flow(STEPS, 0)}<div class="stage"><div>
      <h2 class="title">앵커 게임</h2>
      <p class="sub">정답과 상관없는 숫자를 먼저 보고 나서 물건 가격을 맞혀요. 처음 본 숫자에 생각이 얼마나 끌려가는지 알아보는 게임이에요.</p>
      ${F.howto([
        '숫자를 하나 뽑아요. 정답과는 상관없는 숫자예요.',
        '실제 가격이 그 숫자보다 높은지 낮은지 고르고, 정확히 얼마일지 적어요.',
        `이렇게 ${cfg.rounds}문제를 풀어요. 한 사람당 한 번만 할 수 있어요.`])}
      ${act ? `<div class="banner" style="margin:0 0 16px"><span>끝나지 않은 게임이 있어요: ${esc(act.id)}번 ${esc(act.nickname)} · ${won(act.bet)}원</span><span class="btns"><button class="btn" id="actGo">새 문제로 이어 하기</button><button class="btn" id="actRefund">건 돈 돌려주기</button></span></div>` : ''}
      ${F.todo('운영진이 참가 카드의 QR을 찍으면 시작해요.')}
      <div class="cardin" data-card="anchor"></div>
      <div id="anMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>
    </div>${oddsPanel()}</div>`);
    card = F.cardInput('anchor', lookup);
    card.focus();
    if (act) {
      $('#actGo').onclick = () => { W = { id: act.id, nickname: act.nickname, balance: act.balance }; start(act.bet, act.playId); };
      $('#actRefund').onclick = async e => {
        e.target.disabled = true;
        const r = await api('payout', { id: act.id, playId: act.playId, amount: act.bet, memo: '게임 중단 · 베팅금 환불' });
        if (r.ok || r.code === 'NO_PLAY') { store.del('anc_active'); intro(`${act.id}번에 건 돈 ${won(act.bet)}원을 돌려줬어요.`); } else { e.target.disabled = false; msg($('#anMsg'), 'err', r.msg); }
      };
    }
  }

  async function lookup(id) {
    msg($('#anMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('wallet', { id });
    if (!r.ok) { msg($('#anMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    const w = r.wallet;
    if (w.settled) { msg($('#anMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 최종 정산을 마쳤어요.`); card.clear(); return; }
    if (F.playsLeft(BOOTH, r.played) <= 0) { msg($('#anMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 앵커 게임에 참여했어요. 다른 게임에 참여해 주세요.`); card.clear(); return; }
    if (w.balance < cfg.min) { msg($('#anMsg'), 'err', `지갑에 ${won(w.balance)}원이 있어요. 최소 ${won(cfg.min)}원은 있어야 참여할 수 있어요.`); card.clear(); return; }
    W = w; betScreen();
  }

  /* ---------- 2. 베팅 ---------- */
  function betScreen() {
    const max = Math.min(cfg.max, W.balance);
    const presets = [5000, 10000, 20000, 30000, 50000, 100000].filter(v => v >= cfg.min && v <= max);
    let bet = 0;
    render(`${F.flow(STEPS, 1)}<div class="stage"><div>
      <h2 class="title">얼마를 걸까요?</h2>
      <p class="sub">${esc(W.nickname)} 님(${esc(W.id)}번) 지갑에 <b>${won(W.balance)}원</b>이 있어요.</p>
      ${F.coins(presets, max > (presets[presets.length - 1] || 0) ? max : 0)}
      <div class="money"><input id="bv" inputmode="numeric" autocomplete="off" placeholder="직접 입력" aria-label="걸 금액"><span>원</span></div>
      <p class="note" id="bmsg">${won(cfg.min)}원부터 ${won(max)}원까지 걸 수 있어요.</p>
      <div id="bErr"></div>
      <div class="btns"><button class="btn primary" id="go">이 금액으로 시작</button><button class="btn ghost" id="cancel">취소</button></div>
    </div>${oddsPanel()}</div>`);
    const bv = $('#bv'), go = $('#go'), chips = document.querySelectorAll('#board .chip');
    const valid = () => bet >= cfg.min && bet <= max;
    const set = v => { bet = v; const ok = valid(); if (ok) $('#bErr').innerHTML = '';
      $('#bmsg').textContent = v && !ok ? `${won(cfg.min)}원부터 ${won(max)}원 사이로 적어 주세요.` : `${won(cfg.min)}원부터 ${won(max)}원까지 걸 수 있어요.`;
      chips.forEach(c => c.setAttribute('aria-pressed', +c.dataset.b === v)) };
    chips.forEach(c => c.onclick = () => { bv.value = won(+c.dataset.b); set(+c.dataset.b); kp.classList.add('hide') });
    bv.oninput = () => { const d = digits(bv.value); bv.value = d ? won(d) : ''; set(d) };
    const kp = F.numpad(bv, { money: true, maxLen: 9, compact: true }); kp.classList.add('hide');
    bv.addEventListener('focus', () => kp.classList.remove('hide'));
    bv.addEventListener('click', () => kp.classList.remove('hide'));
    $('#cancel').onclick = () => intro();
    go.onclick = async () => {
      if (!valid()) { msg($('#bErr'), 'err', bet ? `${won(cfg.min)}원부터 ${won(max)}원 사이로 적어 주세요.` : '먼저 칩을 고르거나 금액을 적어 주세요.'); return; }
      go.disabled = true; msg($('#bErr'), 'wait', '지갑에서 돈을 빼는 중…');
      const r = await api('bet', { id: W.id, booth: BOOTH, amount: bet });
      if (!r.ok) { msg($('#bErr'), 'err', r.msg); go.disabled = false; return; }
      W.balance = r.balance;
      store.set('anc_active', { id: W.id, nickname: W.nickname, bet, playId: r.playId, balance: r.balance });
      start(bet, r.playId);
    };
  }

  function start(bet, playId) {
    const items = parseItems(cfg.items);
    if (!items.length) { render('<p>설정에서 상품을 1개 이상 입력해 주세요.</p>'); return }
    const used = new Set();
    G = { bet, playId, rounds: Array.from({ length: cfg.rounds }, () => { const Q = makeQuestion(items, used); Q.anchor = makeAnchor(Q.price); return Q }), i: 0, phase: 'spin' };
    draw();
  }

  /* ---------- 3. 문제 ---------- */
  /* 문제 화면 머리: 진행 막대(몇 번째 문제인지) + 누가 얼마 걸었는지 */
  const head = () => `<div class="toprow">${F.flow(STEPS, 2, `가격 맞히기 · ${G.i + 1}/${G.rounds.length}문제`)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번 · ${won(G.bet)}원 걸었어요</span></div>`;
  function draw() {
    const Q = G.rounds[G.i], n = G.rounds.length;
    if (G.phase === 'spin') {
      render(`${head()}<div class="stage"><div>
        <h2 class="title">숫자를 하나 뽑아 주세요</h2>
        <p class="sub">정답과는 상관없는 무작위 숫자예요.</p>
        <div class="btns"><button class="btn primary" id="spin">숫자 뽑기</button></div></div>${qcard(Q, '?')}</div>`);
      $('#spin').onclick = spin; $('#spin').focus();
    } else if (G.phase === 'hl') {
      render(`${head()}<div class="stage"><div>
        <h2 class="title">실제 가격은 ${won(Q.anchor.v)}원보다 높을까요, 낮을까요?</h2>
        <p class="sub">감으로 골라도 괜찮아요.</p>
        <div class="btns"><button class="btn pick" data-hl="1">높아요</button><button class="btn pick" data-hl="0">낮아요</button></div></div>${qcard(Q, won(Q.anchor.v) + '원')}</div>`);
      document.querySelectorAll('[data-hl]').forEach(b => b.onclick = () => { Q.hl = b.dataset.hl === '1'; G.phase = 'guess'; draw() });
    } else if (G.phase === 'guess') {
      const nextLabel = G.i + 1 < n ? '다음 문제' : '결과 보기';
      render(`${head()}<div class="stage"><div>
        <h2 class="title">정확히 얼마일까요?</h2>
        <p class="sub">정답은 ${n}문제를 다 풀고 나서 한꺼번에 알려 드려요.</p>
        <div class="money"><input id="gv" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="예상 가격"><span>원</span></div>
        <div class="btns kbonly"><button class="btn primary" id="sub" disabled>${nextLabel}</button></div>
      </div>${qcard(Q, won(Q.anchor.v) + '원')}</div>`);
      const gv = $('#gv'), sb = $('#sub');
      F.numpad(gv, { money: true, maxLen: 10, onEnter: () => go(), enterLabel: nextLabel });
      if (!matchMedia('(pointer: coarse)').matches) gv.focus();
      gv.oninput = () => { const d = digits(gv.value.slice(0, 16)); gv.value = d ? won(d) : ''; sb.disabled = !d };
      const go = () => { const v = digits(gv.value); if (!v) return; Q.guess = v;
        Q.err = Math.abs(v - Q.price) / Q.price; Q.pulled = Q.anchor.high ? v > Q.price : v < Q.price;
        G.i++; if (G.i < n) { G.phase = 'spin'; draw() } else finish() };
      sb.onclick = go; gv.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go() } };
    }
  }
  function spin() {
    const Q = G.rounds[G.i]; $('#spin').disabled = true;
    const el = $('#anum'), tg = document.querySelector('.qcard'); tg.classList.add('spin'); el.classList.remove('dim');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let t = 0; const tick = setInterval(() => { el.textContent = won(nice(Q.price * (.2 + Math.random() * 4))) + '원';
      if (++t > (reduce ? 1 : 16)) { clearInterval(tick); tg.classList.remove('spin'); el.textContent = won(Q.anchor.v) + '원'; setTimeout(() => { G.phase = 'hl'; draw() }, 600) } }, 70);
  }

  /* ---------- 4. 정산 ---------- */
  async function finish() {
    const rs = G.rounds, n = rs.length;
    const avg = rs.reduce((s, r) => s + r.err, 0) / n * 100;
    const mult = multOf(avg), pay = Math.round(G.bet * mult / 100) * 100, net = pay - G.bet;
    const pulled = rs.filter(r => r.pulled).length;
    const memo = `평균 오차 ${avg.toFixed(1)}% · ×${mult}`;
    const log = store.get('anc_log_w', []); log.unshift({ id: W.id, n: W.nickname, bet: G.bet, x: mult, pay, err: +avg.toFixed(1), t: Date.now() }); store.set('anc_log_w', log.slice(0, 500));
    drawLog();
    render(`${F.flow(STEPS, 3)}
    <div class="rgrid">
      <div class="rmain">
        <div class="result"><p class="lab">${esc(W.nickname)} 님이 돌려받는 돈</p><div class="amt">${won(pay)}원</div></div>
        ${F.strip([['건 돈', won(G.bet) + '원'], ['평균 오차', avg.toFixed(1) + '%'], ['배율', mult + '배'], ['손익', sign(net) + '원', net >= 0 ? 'okc' : 'badc']])}
        <p class="paystate" id="payState"><span class="spinner"></span>지갑에 넣는 중</p>
        <div class="scroll"><table class="compact"><thead><tr><th>문제</th><th>본 숫자</th><th>내 답</th><th>정답</th><th>오차</th></tr></thead><tbody>
        ${rs.map(r => `<tr><td>${esc(qName(r))}</td><td>${r.anchor.high ? '▲' : '▼'} ${won(r.anchor.v)}</td><td class="${r.pulled ? 'badc' : ''}">${won(r.guess)}${r.pulled ? '<span class="pull">끌림</span>' : ''}</td><td>${won(r.price)}</td><td>${(r.err * 100).toFixed(1)}%</td></tr>`).join('')}
        </tbody></table></div>
        <p class="note">▲▼ 정답보다 높은·낮은 숫자를 봤어요 · 끌림: 그 숫자 쪽으로 끌려간 답</p>
      </div>
      ${F.explainer([
        { h: `숫자 쪽으로 끌려간 답: ${n}개 중 ${pulled}개`, html: `<p>정답보다 높은 숫자(▲)를 본 문제에서 정답보다 높게, 낮은 숫자(▼)를 본 문제에서 정답보다 낮게 답했다면 그 숫자에 끌려간 거예요.</p><p>${pulled ? "표에서 '끌림' 표시가 붙은 답이에요." : '이번에는 숫자에 끌려가지 않았어요. 쉽지 않은 일이에요.'}</p>` },
        { h: '앵커링 효과', html: "<p>처음 본 숫자가 기준점(닻, 앵커)이 되어 판단이 그쪽으로 끌려가는 현상이에요.</p><p>1974년 트버스키와 카너먼의 실험에서는 돌림판에서 나온 숫자가 클수록 사람들이 'UN 회원국 중 아프리카 나라의 비율'을 더 높게 짐작했어요. 정답과 상관없는 숫자였는데도요.</p>" },
        { h: '생활 속의 앵커', html: '<p>줄을 그은 원래 가격 옆의 할인 가격, 협상에서 먼저 부르는 금액, 메뉴판 맨 위의 비싼 메뉴가 앵커 역할을 해요.</p><p>먼저 본 비싼 가격 때문에 그다음 가격이 싸게 느껴지는 거예요.</p>' },
        { h: '앵커에 덜 흔들리려면', html: '<p>숫자를 보기 전에 내 기준을 먼저 정해 두고, 여러 곳의 가격을 비교해 보세요.</p><p>처음 들은 숫자가 정답과 상관없을 수 있다는 걸 떠올리는 것만으로도 도움이 돼요.</p>' }])}
    </div>
    <div class="btns end"><button class="btn primary" id="again" disabled>다음 참가자</button></div>`);
    const req = { id: W.id, playId: G.playId, amount: pay, memo };
    const r = await api('payout', req);
    store.del('anc_active');
    if (r.ok) { $('#payState').textContent = `지갑에 넣었어요 · 잔액 ${won(r.balance)}원`; }
    else {
      const un = store.get('anc_unsent', []); un.push(req); store.set('anc_unsent', un);
      $('#payState').textContent = `아직 못 넣었어요 (${r.msg}). 위쪽 안내에서 다시 보낼 수 있어요.`;
      paintBanner();
    }
    $('#again').disabled = false; $('#again').onclick = () => intro(); $('#again').focus();
  }

  function drawLog() {
    const log = store.get('anc_log_w', []);
    const tb = log.reduce((s, x) => s + x.bet, 0), tp = log.reduce((s, x) => s + x.pay, 0), bal = tb - tp;
    $('#sum').innerHTML = `<div><small>진행한 판</small><b>${log.length}판</b></div><div><small>부스 손익</small><b class="${bal >= 0 ? 'okc' : 'badc'}">${sign(bal)}</b></div>
    <div><small>받은 베팅금</small><b>${won(tb)}</b></div><div><small>돌려준 돈</small><b>${won(tp)}</b></div>`;
    $('#log').innerHTML = log.length ? log.slice(0, 30).map(x => { const d = x.pay - x.bet; return `<li><span class="n">${esc(x.id)}번 ${esc(x.n)}</span><span class="s ${d >= 0 ? 'okc' : 'badc'}">${sign(d)}</span>
    <small><span>${F.fmtTime(x.t)} · 베팅 ${won(x.bet)} · 오차 ${x.err}% · ×${x.x}</span></small></li>` }).join('') : '<li class="muted" style="display:block">아직 진행한 판이 없어요.</li>';
  }

  F.views.anchor = {
    init() {},
    show() { paintBanner(); drawLog(); if (!G) intro(); },
    settings: {
      fill(def) { const a = def ? DEF : cfg; $('#sMin').value = won(a.min); $('#sMax').value = won(a.max); $('#sRounds').value = a.rounds; $('#sQty').checked = a.qty; $('#sBasket').checked = a.basket; $('#sOdds').value = a.odds; $('#sItems').value = a.items; },
      save() {
        const mn = digits($('#sMin').value), mx = digits($('#sMax').value);
        if (!mn || mx < mn) return '최대 베팅이 최소 베팅보다 커야 해요.';
        const its = parseItems($('#sItems').value);
        if (!its.length) return '상품을 한 줄 이상 "이름, 가격, 설명" 형식으로 입력해 주세요.';
        if (!parseOdds($('#sOdds').value).length) return '배당표를 한 줄 이상 "오차, 배율" 형식으로 입력해 주세요.';
        cfg = { min: mn, max: mx, rounds: Math.min(5, Math.max(1, +$('#sRounds').value || 3)), qty: $('#sQty').checked, basket: $('#sBasket').checked, odds: $('#sOdds').value, items: $('#sItems').value };
        store.set('anc_cfg_w', cfg); if (!G) intro();
        return `저장했어요. 상품 ${its.length}개 · 다음 참가자부터 적용돼요.`;
      }
    }
  };
})();
