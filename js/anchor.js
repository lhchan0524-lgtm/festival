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
  const render = h => { $('#board').innerHTML = h };
  const tag = (Q, num) => `<div class="tagwrap"><svg class="string" viewBox="0 0 120 70" aria-hidden="true"><path d="M10 2 Q60 30 60 68 M110 2 Q60 30 60 68" fill="none" stroke="currentColor" stroke-width="2.5" opacity=".55"/></svg>
<div class="ptag"><div class="lab">앵커 숫자</div><div class="num" id="anum">${num}</div><div class="item">${Q.parts.map(p => `<div>${esc(p.name)}${p.q > 1 ? ` × ${p.q}` : ''}</div>`).join('')}</div><div class="unit">${esc(Q.desc || '')}</div></div></div>`;
  const oddsList = me => `<ul class="odds">${parseOdds(cfg.odds).map(o => `<li class="${me === o ? 'me' : ''}"><b>×${o.x}</b>오차 ${o.err}% 이하</li>`).join('')}</ul>`;
  const idleTag = () => tag({ parts: [{ name: '오늘의 상품은?', q: 1 }], desc: '베팅하면 공개돼요' }, '???');

  /* ---------- 미지급 복구 ---------- */
  function paintBanner() {
    const un = store.get('anc_unsent', []);
    const b = $('#banner');
    if (F.current !== 'anchor' || !un.length) { if (F.current === 'anchor') b.innerHTML = ''; return; }
    b.innerHTML = `<div class="banner"><span>지갑에 아직 넣지 못한 배당이 ${un.length}건 있어요: ${un.map(u => `${esc(u.id)}번 ${won(u.amount)}원`).join(', ')}</span><button class="btn" id="unsentGo">다시 보내기</button></div>`;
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
    render(`<div class="stage"><div>
      <div class="kicker">게임 1 · 행동경제학</div>
      <h2 class="big">앵커에 흔들리지 말고 가격을 맞혀라</h2>
      <p class="lead">무작위 숫자(앵커)를 본 뒤 가격 ${cfg.rounds}개를 예상해요. 평균 오차가 작을수록 베팅금이 크게 불어나요. <b>한 사람당 한 번만</b> 참여할 수 있어요.</p>
      ${oddsList()}
      ${act ? `<div class="banner" style="margin:0 0 14px"><span>끝나지 않은 게임: ${esc(act.id)}번 ${esc(act.nickname)} · 베팅 ${won(act.bet)}원</span><span class="btns"><button class="btn" id="actGo">새 문제로 이어서</button><button class="btn ghost" id="actRefund">베팅금 돌려주기</button></span></div>` : ''}
      <div class="field" style="margin-bottom:6px">참가 카드</div>
      <div class="cardin" data-card="anchor"></div>
      <div id="anMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>
    </div>${idleTag()}</div>`);
    card = F.cardInput('anchor', lookup);
    card.focus();
    if (act) {
      $('#actGo').onclick = () => { W = { id: act.id, nickname: act.nickname, balance: act.balance }; start(act.bet, act.playId); };
      $('#actRefund').onclick = async e => {
        e.target.disabled = true;
        const r = await api('payout', { id: act.id, playId: act.playId, amount: act.bet, memo: '게임 중단 · 베팅금 환불' });
        if (r.ok || r.code === 'NO_PLAY') { store.del('anc_active'); intro(`${act.id}번에 베팅금 ${won(act.bet)}원을 돌려줬어요.`); } else { e.target.disabled = false; msg($('#anMsg'), 'err', r.msg); }
      };
    }
  }

  async function lookup(id) {
    msg($('#anMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('wallet', { id });
    if (!r.ok) { msg($('#anMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    const w = r.wallet;
    if (w.settled) { msg($('#anMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 최종 정산을 마쳤어요.`); card.clear(); return; }
    if (F.playsLeft(BOOTH, r.played) <= 0) { msg($('#anMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 앵커 게임에 참여했어요. 다른 게임을 즐겨 주세요!`); card.clear(); return; }
    if (w.balance < cfg.min) { msg($('#anMsg'), 'err', `잔액이 ${won(w.balance)}원이라 최소 베팅(${won(cfg.min)}원)보다 적어요.`); card.clear(); return; }
    W = w; betScreen();
  }

  /* ---------- 2. 베팅 ---------- */
  function betScreen() {
    const max = Math.min(cfg.max, W.balance);
    const presets = [5000, 10000, 20000, 30000, 50000, 100000].filter(v => v >= cfg.min && v <= max);
    let bet = 0;
    render(`<div class="stage"><div>
      <div class="kicker">게임 1 · 베팅</div>
      <div class="wal"><span><b>${esc(W.nickname)}</b> <span class="muted">${esc(W.id)}번</span></span><span class="bal">${won(W.balance)}원</span></div>
      ${oddsList()}
      <div class="field" style="margin-bottom:6px">베팅 금액</div>
      <div class="chips">${presets.map(v => `<button class="chip" data-b="${v}" aria-pressed="false">${won(v)}원</button>`).join('')}${max > (presets[presets.length - 1] || 0) ? `<button class="chip" data-b="${max}" aria-pressed="false">전부 ${won(max)}원</button>` : ''}</div>
      <div class="money"><input id="bv" inputmode="numeric" autocomplete="off" placeholder="직접 입력" aria-label="베팅 금액"><span>원</span></div>
      <p class="muted" id="bmsg">${won(cfg.min)}원 ~ ${won(max)}원</p>
      <div id="bErr"></div>
      <div class="btns"><button class="btn red" id="go" disabled>베팅하고 시작</button><button class="btn ghost" id="cancel">취소</button></div>
    </div>${idleTag()}</div>`);
    const bv = $('#bv'), go = $('#go'), chips = document.querySelectorAll('.chip');
    const set = v => { bet = v; const ok = v >= cfg.min && v <= max; go.disabled = !ok;
      $('#bmsg').textContent = v && !ok ? `${won(cfg.min)}원 ~ ${won(max)}원 사이로 입력해 주세요.` : `${won(cfg.min)}원 ~ ${won(max)}원`;
      chips.forEach(c => c.setAttribute('aria-pressed', +c.dataset.b === v)) };
    chips.forEach(c => c.onclick = () => { bv.value = won(+c.dataset.b); set(+c.dataset.b); kp.classList.add('hide') });
    bv.oninput = () => { const d = digits(bv.value); bv.value = d ? won(d) : ''; set(d) };
    const kp = F.numpad(bv, { money: true, maxLen: 9, compact: true }); kp.classList.add('hide');
    bv.addEventListener('focus', () => kp.classList.remove('hide'));
    bv.addEventListener('click', () => kp.classList.remove('hide'));
    $('#cancel').onclick = () => intro();
    go.onclick = async () => {
      go.disabled = true; msg($('#bErr'), 'wait', '지갑에서 베팅금을 빼는 중…');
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
  const head = () => `<div class="steps">${G.rounds.map((_, k) => `<i class="${k < G.i ? 'done' : k === G.i ? 'on' : ''}"></i>`).join('')}</div>
<div class="betbar"><span>${esc(W.nickname)} · ${esc(W.id)}번</span><span>베팅 ${won(G.bet)}원</span></div>`;
  function draw() {
    const Q = G.rounds[G.i], n = G.rounds.length;
    const title = `<span class="qkind">${Q.kind}</span><h2 class="qtitle">${esc(qName(Q))}</h2>`;
    if (G.phase === 'spin') {
      render(`${head()}<div class="stage"><div><div class="kicker">문제 ${G.i + 1} / ${n}</div>${title}<p class="lead">${esc(Q.desc || '')}</p>
        <p>먼저 앵커 숫자를 뽑아요. 이 숫자는 <b>무작위</b>로 정해져요.</p>
        <div class="btns"><button class="btn red" id="spin">앵커 뽑기</button></div></div>${tag(Q, '?')}</div>`);
      $('#spin').onclick = spin; $('#spin').focus();
    } else if (G.phase === 'hl') {
      render(`${head()}<div class="stage"><div><div class="kicker">문제 ${G.i + 1} · 질문 1</div>${title}
        <p style="font-size:20px;font-weight:800;margin:0 0 12px">실제 가격은 ${won(Q.anchor.v)}원보다</p>
        <div class="btns"><button class="btn red" data-hl="1">높다</button><button class="btn" data-hl="0">낮다</button></div></div>${tag(Q, won(Q.anchor.v) + '원')}</div>`);
      document.querySelectorAll('[data-hl]').forEach(b => b.onclick = () => { Q.hl = b.dataset.hl === '1'; G.phase = 'guess'; draw() });
    } else if (G.phase === 'guess') {
      render(`${head()}<div class="stage"><div><div class="kicker">문제 ${G.i + 1} · 질문 2</div>${title}
        <p style="font-size:20px;font-weight:800;margin:0 0 12px">그럼 정확히 얼마일까요?</p>
        <div class="money"><input id="gv" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="예상 가격"><span>원</span></div>
        <div class="btns kbonly"><button class="btn red" id="sub" disabled>${G.i + 1 < n ? '제출하고 다음 문제' : '제출하고 결과 보기'}</button></div>
        <p class="muted">정답은 마지막에 한꺼번에 공개돼요.</p></div>${tag(Q, won(Q.anchor.v) + '원')}</div>`);
      const gv = $('#gv'), sb = $('#sub');
      F.numpad(gv, { money: true, maxLen: 10, onEnter: () => go(), enterLabel: G.i + 1 < n ? '제출 → 다음 문제' : '제출 → 결과 보기' });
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
    const el = $('#anum'), tg = document.querySelector('.ptag'); tg.classList.add('spin');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let t = 0; const tick = setInterval(() => { el.textContent = won(nice(Q.price * (.2 + Math.random() * 4))) + '원';
      if (++t > (reduce ? 1 : 16)) { clearInterval(tick); tg.classList.remove('spin'); el.textContent = won(Q.anchor.v) + '원'; setTimeout(() => { G.phase = 'hl'; draw() }, 700) } }, 70);
  }

  /* ---------- 4. 정산 ---------- */
  async function finish() {
    const rs = G.rounds, n = rs.length;
    const avg = rs.reduce((s, r) => s + r.err, 0) / n * 100;
    const mult = multOf(avg), pay = Math.round(G.bet * mult / 100) * 100, net = pay - G.bet;
    const meOdd = parseOdds(cfg.odds).find(o => avg <= o.err);
    const pulled = rs.filter(r => r.pulled).length;
    const memo = `평균 오차 ${avg.toFixed(1)}% · ×${mult}`;
    const log = store.get('anc_log_w', []); log.unshift({ id: W.id, n: W.nickname, bet: G.bet, x: mult, pay, err: +avg.toFixed(1), t: Date.now() }); store.set('anc_log_w', log.slice(0, 500));
    drawLog();
    render(`<div class="kicker">결과 · ${esc(W.nickname)} · ${esc(W.id)}번</div>
    <h2 class="big">평균 오차 ${avg.toFixed(1)}% → ×${mult}</h2>
    <div class="payout"><div class="lab">지갑에 들어갈 돈</div><div class="amt">${won(pay)}원</div>
    <p>베팅 ${won(G.bet)}원 · 손익 <b>${sign(net)}원</b></p><p id="payState"><span class="spinner"></span>지갑에 넣는 중…</p></div>
    ${oddsList(meOdd)}
    <div class="scroll"><table><thead><tr><th>문제</th><th>앵커</th><th>내 예상</th><th>정답</th><th>오차</th></tr></thead><tbody>
    ${rs.map(r => `<tr><td>${esc(qName(r))}</td><td>${r.anchor.high ? '▲' : '▼'} ${won(r.anchor.v)}</td><td class="${r.pulled ? 'badc' : ''}">${won(r.guess)}</td><td>${won(r.price)}</td><td>${(r.err * 100).toFixed(1)}%</td></tr>`).join('')}
    </tbody></table></div>
    <p class="muted">▲ 정답보다 높은 앵커 · ▼ 낮은 앵커 · 빨간 숫자는 앵커 쪽으로 끌려간 예상</p>
    <div class="explain"><h3>앵커에 끌려간 횟수: ${pulled} / ${n}</h3>
    <div class="meter"><i style="width:${pulled / n * 100}%"></i></div>
    <p><b>앵커링 효과</b>란 처음 본 숫자가 기준점(닻)이 되어 이후 판단이 그쪽으로 끌려가는 현상이에요. 1974년 트버스키와 카너먼의 실험에서, 돌림판으로 나온 무작위 숫자가 클수록 사람들은 'UN 회원국 중 아프리카 나라의 비율'을 더 높게 추정했어요.</p>
    <p>생활 속 예: 원래 가격에 줄을 긋고 할인가를 보여 주는 가격표, 협상에서 먼저 부르는 금액, 메뉴판 맨 위의 비싼 메뉴.</p></div>
    <div class="btns" style="margin-top:18px"><button class="btn red" id="again" disabled>다음 참가자</button></div>`);
    const req = { id: W.id, playId: G.playId, amount: pay, memo };
    const r = await api('payout', req);
    store.del('anc_active');
    if (r.ok) { $('#payState').textContent = `입금 완료 · 현재 잔액 ${won(r.balance)}원`; }
    else {
      const un = store.get('anc_unsent', []); un.push(req); store.set('anc_unsent', un);
      $('#payState').textContent = `아직 지갑에 넣지 못했어요 (${r.msg}). 위쪽 안내에서 다시 보낼 수 있어요.`;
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
