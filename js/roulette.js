/* 룰렛 (유럽식, 0 하나): 카드 확인 → 어디에 걸지(실제 룰렛 테이블) → 얼마 걸지 → 룰렛 돌리기 → 결과
   걸 수 있는 곳: 빨강·검정·홀수·짝수(2배), 1~12·13~24·25~36(3배), 숫자 하나(36배). 한 판에 한 곳만.
   어디에 걸어도 기대값은 36/37 ≈ 0.973 (하우스 엣지 약 2.7%). 위험의 크기만 달라요. */
(() => {
  const { $, esc, won, digits, sign, store, api, msg } = F;
  const BOOTH = 'roulette';
  const DEF = { min: 5000, max: 50000, maxNum: 10000 };
  let cfg = Object.assign({}, DEF, store.get('rl_cfg', {}));
  const STEPS = ['카드 확인', '걸 곳', '걸 돈', '룰렛', '결과'];
  const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const colorOf = n => n === 0 ? 'green' : RED.has(n) ? 'red' : 'black';
  const COLOR_KO = { red: '빨강', black: '검정', green: '초록(0)' };
  const OUT = {
    red: { name: '빨강', x: 2, cells: 18, hit: n => colorOf(n) === 'red' },
    black: { name: '검정', x: 2, cells: 18, hit: n => colorOf(n) === 'black' },
    odd: { name: '홀수', x: 2, cells: 18, hit: n => n > 0 && n % 2 === 1 },
    even: { name: '짝수', x: 2, cells: 18, hit: n => n > 0 && n % 2 === 0 },
    d1: { name: '1~12', x: 3, cells: 12, hit: n => n >= 1 && n <= 12 },
    d2: { name: '13~24', x: 3, cells: 12, hit: n => n >= 13 && n <= 24 },
    d3: { name: '25~36', x: 3, cells: 12, hit: n => n >= 25 && n <= 36 },
  };
  const betOf = k => OUT[k] || (/^n\d+$/.test(k) ? { name: `숫자 ${k.slice(1)}`, x: 36, cells: 1, hit: n => n === +k.slice(1), num: true } : null);
  const pct = c => (c / 37 * 100).toFixed(1) + '%';

  function rand() { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; }
  const spinResult = () => window.__rlNext != null ? window.__rlNext : Math.floor(rand() * 37); // __rlNext: 테스트용

  let G = null, W = null, card = null;
  const render = h => { $('#rlBoard').innerHTML = h };

  /* 최근 나온 숫자 (이 패드 기준): 실제 카지노 전광판처럼. 결과 화면에서 '도박사의 오류'를 설명할 때 써요 */
  const hist = () => store.get('rl_hist', []);
  const histHtml = (hl) => { const h = hist().slice(0, 14); return `<div class="rhist"><span>최근 나온 숫자</span>${h.length ? `<ol>${h.map((n, i) => `<li class="${colorOf(n)}${hl && i === 0 ? ' new' : ''}">${n}</li>`).join('')}</ol>` : '<em>아직 없어요</em>'}</div>`; };

  /* 배당표 (펠트에 인쇄된 표) */
  const payPanel = () => `<aside class="panel"><h3>배당표</h3><p>맞히면 건 돈의 이만큼을 돌려받아요. 칸은 0부터 36까지 37개예요.</p>
<ul class="odds"><li><span>빨강·검정 / 홀수·짝수</span><b>2배</b></li><li><span>1~12 · 13~24 · 25~36</span><b>3배</b></li><li><span>숫자 하나</span><b>36배</b></li><li><span>0이 나오면</span><b>숫자 0에 건 사람만 36배</b></li></ul></aside>`;

  /* 실제 룰렛 테이블 배치: 왼쪽 0, 숫자 3줄 × 12칸, 아래 구역과 바깥 칸 */
  function boardHtml(sel) {
    const cell = (k, label, cls, style) => `<button type="button" class="rc ${cls}${sel === k ? ' on' : ''}" data-bet="${k}" style="${style}" aria-pressed="${sel === k}" aria-label="${esc(betOf(k).name)}">${label}</button>`;
    let h = cell('n0', '0', 'green', 'grid-column:1;grid-row:1/4');
    for (let c = 0; c < 12; c++) for (let r = 0; r < 3; r++) { const n = c * 3 + (3 - r); h += cell('n' + n, n, colorOf(n), `grid-column:${c + 2};grid-row:${r + 1}`); }
    ['d1', 'd2', 'd3'].forEach((k, i) => { h += cell(k, OUT[k].name, 'out', `grid-column:${2 + i * 4}/span 4;grid-row:4`); });
    [['even', '짝수', 'out'], ['red', '빨강', 'out redo'], ['black', '검정', 'out blacko'], ['odd', '홀수', 'out']].forEach(([k, l, c], i) => { h += cell(k, l, c, `grid-column:${2 + i * 3}/span 3;grid-row:5`); });
    return `<div class="rboard" role="group" aria-label="룰렛 테이블">${h}</div>`;
  }

  /* 룰렛 바퀴 (SVG, 37칸) */
  const STEP = 360 / 37;
  function wheelSvg() {
    const R = 190, r0 = 120, C = 200; let h = '';
    ORDER.forEach((n, i) => {
      const a0 = (i * STEP - STEP / 2 - 90) * Math.PI / 180, a1 = (i * STEP + STEP / 2 - 90) * Math.PI / 180;
      const p = (rr, a) => `${(C + rr * Math.cos(a)).toFixed(2)} ${(C + rr * Math.sin(a)).toFixed(2)}`;
      h += `<path class="pk ${colorOf(n)}" d="M${p(r0, a0)} L${p(R, a0)} A${R} ${R} 0 0 1 ${p(R, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)}Z"/>`;
      const am = i * STEP; h += `<text class="pkn" transform="rotate(${am.toFixed(2)} ${C} ${C})" x="${C}" y="${C - R + 24}" text-anchor="middle">${n}</text>`;
    });
    return `<svg viewBox="0 0 400 400" class="wheel" id="rlWheel" aria-hidden="true"><circle cx="200" cy="200" r="198" class="rim"/>${h}<circle cx="200" cy="200" r="118" class="cone"/><circle cx="200" cy="200" r="34" class="hubc"/></svg>`;
  }

  /* ---------- 미지급 복구 ---------- */
  function paintBanner() {
    if (F.current !== BOOTH) return;
    const un = store.get('rl_unsent', []);
    $('#banner').innerHTML = un.length ? `<div class="banner"><span>지갑에 아직 넣지 못한 돈이 ${un.length}건 있어요: ${un.map(u => `${esc(u.id)}번 ${won(u.amount)}원`).join(', ')}</span><button class="btn" id="rlUnsent">다시 보내기</button></div>` : '';
    if (un.length) $('#rlUnsent').onclick = async () => {
      const left = []; for (const u of un) { const r = await api('payout', u); if (!r.ok && r.code !== 'NO_PLAY') left.push(u); }
      store.set('rl_unsent', left); paintBanner();
    };
  }

  /* ---------- 1. 카드 확인 ---------- */
  function intro(note) {
    G = null; W = null;
    const act = store.get('rl_active', null);
    const lim = F.state.limits[BOOTH] || 1;
    render(`${F.flow(STEPS, 0)}<div class="stage"><div>
      <h2 class="title">룰렛</h2>
      <p class="sub">돌아가는 룰렛에서 공이 어느 칸에 멈출지 맞히는 게임이에요. 한 사람당 ${lim}번까지 할 수 있어요.</p>
      ${F.howto([
        '룰렛 테이블에서 걸 곳을 하나 골라요. 확률이 낮을수록 맞혔을 때 많이 받아요.',
        '걸 돈을 정하고 룰렛을 돌려요.',
        '멈춘 칸이 고른 곳에 들어가면 배당만큼 돌려받아요.'])}
      ${act ? `<div class="banner" style="margin:0 0 16px"><span>끝나지 않은 게임이 있어요: ${esc(act.id)}번 ${esc(act.nickname)} · ${won(act.total)}원</span><button class="btn" id="rlFix">${act.result != null ? '결과대로 정산하기' : '건 돈 돌려주기'}</button></div>` : ''}
      ${F.todo('운영진이 참가 카드의 QR을 찍으면 시작해요.')}
      <div class="cardin" data-card="roulette"></div>
      <div id="rlMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>
    </div>${payPanel()}</div>`);
    card = F.cardInput('roulette', lookup);
    card.focus();
    if (act) $('#rlFix').onclick = async e => {
      e.target.disabled = true;
      const b = betOf(act.bet), done = act.result != null;
      const pay = done ? (b.hit(act.result) ? act.total * b.x : 0) : act.total;
      const memo = done ? `룰렛 · 중단 후 정산 ${b.name} · ${act.result}` : '게임 중단 · 걸린 돈 환불';
      const r = await api('payout', { id: act.id, playId: act.playId, amount: pay, memo });
      if (r.ok || r.code === 'NO_PLAY') {
        store.del('rl_active');
        if (done) { const h = hist(); h.unshift(act.result); store.set('rl_hist', h.slice(0, 60)); logPlay({ id: act.id, n: act.nickname, bet: act.total, pay, o: `${b.name} · ${act.result}` }); }
        intro(`${act.id}번에 ${won(pay)}원을 넣었어요.`);
      } else { e.target.disabled = false; msg($('#rlMsg'), 'err', r.msg); }
    };
  }

  async function lookup(id) {
    msg($('#rlMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('wallet', { id });
    if (!r.ok) { msg($('#rlMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    const w = r.wallet, left = F.playsLeft(BOOTH, r.played);
    if (w.settled) { msg($('#rlMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 최종 정산을 마쳤어요.`); card.clear(); return; }
    if (r.pending.some(p => p.booth === BOOTH)) { msg($('#rlMsg'), 'err', `${w.id}번 카드로 진행 중인 룰렛이 있어요. 관리 화면에서 확인해 주세요.`); card.clear(); return; }
    if (left <= 0) { msg($('#rlMsg'), 'err', `${w.id}번 ${w.nickname} 님은 룰렛을 ${F.state.limits[BOOTH]}번 모두 했어요. 다른 게임에 참여해 주세요.`); card.clear(); return; }
    if (w.balance < cfg.min) { msg($('#rlMsg'), 'err', `지갑에 ${won(w.balance)}원이 있어요. 최소 ${won(cfg.min)}원은 있어야 참여할 수 있어요.`); card.clear(); return; }
    W = w; W.left = left; G = { bet: null, amount: 0 }; pickScreen();
  }

  /* ---------- 2. 어디에 걸까요? ---------- */
  function pickScreen() {
    render(`<div class="toprow">${F.flow(STEPS, 1)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번${F.playsTag(BOOTH, W.left)}</span></div>
      <h2 class="title">어디에 걸까요?</h2>
      <p class="sub" style="margin-bottom:14px">테이블에서 칸을 하나 누르세요. 확률이 낮을수록 맞혔을 때 많이 받아요.</p>
      ${histHtml()}
      ${boardHtml(G.bet)}
      <p class="rpick" id="rlPick"></p>
      <div id="rlErr"></div>
      <div class="btns"><button class="btn primary" id="rlNext">다음</button><button class="btn ghost" id="rlCancel">취소</button></div>`);
    const paint = () => {
      document.querySelectorAll('#rlBoard .rc').forEach(c => { const on = c.dataset.bet === G.bet; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
      const b = G.bet && betOf(G.bet);
      $('#rlPick').innerHTML = b ? `<b>${esc(b.name)}</b> · 맞힐 확률 ${b.cells}/37 (${pct(b.cells)}) · 맞히면 <b>${b.x}배</b>` : '아직 고르지 않았어요.';
      if (b) $('#rlErr').innerHTML = '';
    };
    document.querySelectorAll('#rlBoard .rc').forEach(c => c.onclick = () => { G.bet = c.dataset.bet; paint(); });
    $('#rlCancel').onclick = () => intro();
    $('#rlNext').onclick = () => { if (!G.bet) { msg($('#rlErr'), 'err', '먼저 걸 곳을 하나 골라 주세요.'); return; } betScreen(); };
    paint();
  }

  /* ---------- 3. 얼마를 걸까요? ---------- */
  function betScreen() {
    const b = betOf(G.bet);
    const cap = b.num ? Math.min(cfg.max, cfg.maxNum) : cfg.max;
    const max = Math.floor(Math.min(cap, W.balance) / 1000) * 1000;
    const presets = [5000, 10000, 20000, 30000, 50000, 100000].filter(v => v >= cfg.min && v <= max);
    let bet = 0;
    render(`<div class="toprow">${F.flow(STEPS, 2)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번${F.playsTag(BOOTH, W.left)}</span></div><div class="stage"><div>
      <h2 class="title">얼마를 걸까요?</h2>
      <p class="sub">${esc(W.nickname)} 님 지갑에 <b>${won(W.balance)}원</b>이 있어요.</p>
      ${F.coins(presets, max > (presets[presets.length - 1] || 0) ? max : 0)}
      <div class="money"><input id="rlBv" inputmode="numeric" autocomplete="off" placeholder="직접 입력" aria-label="걸 금액"><span>원</span></div>
      <p class="note" id="rlBmsg">${won(cfg.min)}원부터 ${won(max)}원까지, 1,000원 단위로 걸 수 있어요.${b.num ? ` 숫자 하나에는 ${won(Math.min(cfg.max, cfg.maxNum))}원까지예요.` : ''}</p>
      <div id="rlErr"></div>
      <div class="btns"><button class="btn primary" id="rlGo">이 금액으로 걸기</button><button class="btn ghost" id="rlBack">다시 고르기</button></div>
    </div>
    <aside class="panel rmine"><h3>고른 곳</h3>
      <div class="rchosen"><span class="rtoken ${b.num ? colorOf(+G.bet.slice(1)) : G.bet === 'red' ? 'red' : G.bet === 'black' ? 'black' : 'out'}">${b.num ? G.bet.slice(1) : ''}</span><b>${esc(b.name)}</b></div>
      <ul class="odds"><li><span>맞힐 확률</span><b>${b.cells}/37 (${pct(b.cells)})</b></li><li><span>맞히면</span><b>${b.x}배</b></li><li><span>맞히면 받는 돈</span><b id="rlWin">-</b></li></ul></aside></div>`);
    const bv = $('#rlBv'), go = $('#rlGo'), chips = document.querySelectorAll('#rlBoard .chip');
    const valid = () => bet >= cfg.min && bet <= max && bet % 1000 === 0;
    const set = v => { bet = v; const ok = valid(); if (ok) $('#rlErr').innerHTML = '';
      $('#rlWin').textContent = ok ? won(v * b.x) + '원' : '-';
      chips.forEach(c => c.setAttribute('aria-pressed', +c.dataset.b === v)) };
    chips.forEach(c => c.onclick = () => { bv.value = won(+c.dataset.b); set(+c.dataset.b); kp.classList.add('hide') });
    bv.oninput = () => { const d = digits(bv.value); bv.value = d ? won(d) : ''; set(d) };
    const kp = F.numpad(bv, { money: true, maxLen: 9, compact: true }); kp.classList.add('hide');
    bv.addEventListener('focus', () => kp.classList.remove('hide'));
    bv.addEventListener('click', () => kp.classList.remove('hide'));
    $('#rlBack').onclick = pickScreen;
    go.onclick = async () => {
      if (!valid()) { msg($('#rlErr'), 'err', bet ? `${won(cfg.min)}원부터 ${won(max)}원 사이로, 1,000원 단위로 적어 주세요.` : '먼저 칩을 고르거나 금액을 적어 주세요.'); return; }
      go.disabled = true; msg($('#rlErr'), 'wait', '지갑에서 돈을 빼는 중…');
      const r = await api('bet', { id: W.id, booth: BOOTH, amount: bet });
      if (!r.ok) { msg($('#rlErr'), 'err', r.msg); go.disabled = false; return; }
      W.balance = r.balance; G.amount = bet; G.playId = r.playId; G.result = null;
      store.set('rl_active', { id: W.id, nickname: W.nickname, playId: r.playId, total: bet, bet: G.bet, result: null });
      spinScreen();
    };
  }

  /* ---------- 4. 룰렛 돌리기 ---------- */
  function spinScreen() {
    const b = betOf(G.bet);
    render(`<div class="toprow">${F.flow(STEPS, 3)}<span class="meta">${esc(W.nickname)} · ${esc(b.name)}에 ${won(G.amount)}원 걸었어요${F.playsTag(BOOTH, W.left)}</span></div>
      <div class="rspin">
        <div class="wheelwrap"><i class="ptr" aria-hidden="true"></i>${wheelSvg()}</div>
        <div class="tside">
          <p class="tlab">고른 곳</p>
          <div class="rbig">${esc(b.name)}</div>
          <p class="tpay">맞히면 <b>${won(G.amount * b.x)}원</b> · 확률 ${pct(b.cells)}</p>
          <div class="rout" id="rlOut" aria-live="polite"></div>
          <button class="btn primary sell" id="rlSpin">룰렛 돌리기</button>
          <p class="note" id="rlNote">버튼을 누르면 룰렛이 돌아가요.</p>
        </div>
      </div>`);
    const btn = $('#rlSpin');
    btn.focus();
    btn.onclick = () => {
      btn.onclick = null; btn.disabled = true; btn.textContent = '돌아가는 중…';
      const n = spinResult(); G.result = n;
      const act = store.get('rl_active', {}); act.result = n; store.set('rl_active', act); // 돌리는 순간 결과 고정 (새로 고침으로 피할 수 없게)
      const i = ORDER.indexOf(n), jitter = (rand() - .5) * STEP * .6;
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const dur = reduce ? 600 : 4600, turns = reduce ? 1 : 6;
      const wheel = $('#rlWheel');
      wheel.style.transition = `transform ${dur}ms cubic-bezier(.12,.62,.08,1)`;
      requestAnimationFrame(() => { wheel.style.transform = `rotate(${(turns * 360 - i * STEP + jitter).toFixed(2)}deg)`; });
      setTimeout(() => {
        const hit = b.hit(n);
        $('#rlOut').innerHTML = `<span class="rball ${colorOf(n)}">${n}</span><span>${COLOR_KO[colorOf(n)]}${n ? ` · ${n % 2 ? '홀수' : '짝수'}` : ''} · ${hit ? '맞혔어요' : '아쉬워요'}</span>`;
        btn.textContent = hit ? '맞혔어요' : '아쉬워요';
        $('#rlNote').textContent = '잠시 뒤 결과를 보여 드려요.';
        setTimeout(resolve, 1400);
      }, dur + 150);
    };
  }

  /* ---------- 5. 결과 ---------- */
  async function resolve() {
    const b = betOf(G.bet), n = G.result, hit = b.hit(n);
    const pay = hit ? G.amount * b.x : 0, net = pay - G.amount;
    const h = hist(); h.unshift(n); store.set('rl_hist', h.slice(0, 60));
    // 최근 결과에서 같은 색이 몇 번 연속으로 나왔는지 (도박사의 오류 설명용)
    let streak = 0; const c0 = colorOf(h[0]); for (const x of h) { if (colorOf(x) === c0 && c0 !== 'green') streak++; else break; }
    const memo = `룰렛 · ${b.name} · ${n}`;
    const pages = [
      { h: '같은 기대값, 다른 위험', html: `<div class="scroll"><table class="compact"><thead><tr><th>건 곳</th><th>맞힐 확률</th><th>맞히면</th><th>평균</th></tr></thead><tbody>
        <tr><td>빨강·검정·홀수·짝수</td><td>18/37</td><td>2배</td><td>0.973배</td></tr><tr><td>1~12 같은 구역</td><td>12/37</td><td>3배</td><td>0.973배</td></tr><tr><td>숫자 하나</td><td>1/37</td><td>36배</td><td>0.973배</td></tr></tbody></table></div>
        <p>어디에 걸어도 평균적으로는 건 돈의 97.3%를 돌려받아요. 다른 건 <b>위험의 크기</b>예요. 확률이 낮을수록 크게 받지만, 대부분은 잃어요.</p><p>투자에서도 높은 수익을 노리면 높은 위험이 따라와요.</p>` },
      { h: '하우스 엣지 2.7%', html: '<p>칸은 37개인데, 숫자 하나를 맞혀도 36배만 줘요. 0 칸 하나만큼 카지노가 유리해요.</p><p>그래서 많이 돌릴수록 카지노는 사람들이 건 돈의 약 2.7%를 벌어요. 0과 00이 있는 미국식 룰렛은 약 5.3%예요.</p>' },
      { h: '도박사의 오류', html: `<p>${streak >= 2 ? `방금 ${COLOR_KO[c0]}이 ${streak}번 연속으로 나왔어요. 그래도` : '빨강이 여러 번 연속으로 나와도'} 다음에 반대 색이 나올 확률은 그대로예요(18/37). 룰렛은 앞의 결과를 기억하지 못해요.</p><p>1913년 몬테카를로 카지노에서는 검정이 26번 연속으로 나왔고, "이제는 빨강 차례"라며 돈을 건 사람들이 큰돈을 잃었어요. 카지노가 최근 나온 숫자를 보여 주는 것도 이런 착각을 부추기기 때문이에요.</p>` },
      { h: '작은 확률을 크게 느끼는 마음', html: '<p>1/37처럼 아주 작은 확률은 실제보다 크게 느껴지기 쉬워요. 큰 상금 앞에서 "혹시 나도?" 하게 되는 거예요.</p><p>복권이 잘 팔리는 이유와 같아요. 행동경제학에서는 이것을 <b>확률 가중</b>이라고 해요.</p>' }];
    render(`<div class="toprow">${F.flow(STEPS, 4)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번${F.playsTag(BOOTH, W.left)}</span></div>
    <div class="rgrid even">
      <div class="rmain">
        <div class="rres"><span class="rball big ${colorOf(n)}">${n}</span><div class="result"><p class="lab">${hit ? '맞혔어요' : '아쉬워요'} · 돌려받는 돈</p><div class="amt">${won(pay)}원</div></div></div>
        ${F.strip([['건 곳', b.name], ['건 돈', won(G.amount) + '원'], ['배율', hit ? b.x + '배' : '0배'], ['손익', sign(net) + '원', net >= 0 ? 'okc' : 'badc']])}
        <p class="paystate" id="rlPay"><span class="spinner"></span>지갑에 넣는 중</p>
        ${histHtml(true)}
      </div>
      ${F.explainer(pages)}
    </div>
    ${F.againBtns('rl')}`);
    logPlay({ id: W.id, n: W.nickname, bet: G.amount, pay, o: `${b.name} · ${n}` });
    const req = { id: W.id, playId: G.playId, amount: pay, memo };
    const r = await api('payout', req);
    store.del('rl_active');
    if (r.ok) $('#rlPay').textContent = `지갑에 넣었어요 · 잔액 ${won(r.balance)}원 · 룰렛 ${Math.max(0, W.left - 1)}번 남음`;
    else { const un = store.get('rl_unsent', []); un.push(req); store.set('rl_unsent', un); $('#rlPay').textContent = `아직 못 넣었어요 (${r.msg}). 위쪽 안내에서 다시 보낼 수 있어요.`; paintBanner(); }
    F.setAgain('rl', { ok: r.ok, left: W.left - 1, balance: r.balance, min: cfg.min, onRetry: () => { const id = W.id; intro(); lookup(id); }, onNext: () => intro() });
  }

  /* ---------- 부스 기록 ---------- */
  function logPlay(x) { const log = store.get('rl_log', []); log.unshift(Object.assign({ t: Date.now() }, x)); store.set('rl_log', log.slice(0, 300)); drawLog(); }
  function drawLog() {
    if (!$('#rlSum')) return;
    const log = store.get('rl_log', []);
    const tb = log.reduce((s, x) => s + x.bet, 0), tp = log.reduce((s, x) => s + x.pay, 0), bal = tb - tp;
    $('#rlSum').innerHTML = `<div><small>진행한 판</small><b>${log.length}판</b></div><div><small>부스 손익</small><b class="${bal >= 0 ? 'okc' : 'badc'}">${sign(bal)}</b></div>
    <div><small>받은 돈</small><b>${won(tb)}</b></div><div><small>돌려준 돈</small><b>${won(tp)}</b></div>`;
    $('#rlLog').innerHTML = log.length ? log.slice(0, 30).map(x => { const d = x.pay - x.bet; return `<li><span class="n">${esc(x.id)}번 ${esc(x.n)}</span><span class="s ${d >= 0 ? 'okc' : 'badc'}">${sign(d)}</span><small><span>${F.fmtTime(x.t)} · ${esc(x.o)}</span></small></li>` }).join('')
      : '<li class="muted" style="display:block">아직 진행한 판이 없어요.</li>';
  }

  F.views.roulette = {
    init() {},
    show() { paintBanner(); drawLog(); if (!G) intro(); },
    settings: {
      fill(def) { const a = def ? DEF : cfg; $('#sRlMin').value = won(a.min); $('#sRlMax').value = won(a.max); $('#sRlNum').value = won(a.maxNum); },
      save() {
        const mn = digits($('#sRlMin').value), mx = digits($('#sRlMax').value), nm = digits($('#sRlNum').value);
        if (!mn || mx < mn) return '최대 베팅이 최소 베팅보다 커야 해요.';
        if (!nm || nm < mn) return '숫자 하나 최대 베팅은 최소 베팅보다 커야 해요.';
        cfg = { min: mn, max: mx, maxNum: nm }; store.set('rl_cfg', cfg); if (!G) intro();
        return '저장했어요. 다음 참가자부터 적용돼요.';
      }
    },
    _test: { betOf, colorOf, ORDER }
  };
})();
