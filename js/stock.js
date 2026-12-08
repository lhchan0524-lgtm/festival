/* 배율 주식: 카드 확인 → 베팅(주식 사기) → 15초 거래(원할 때 팔기) → 결과와 '그때 팔았다면' 비교
   배율 움직임: 0.1초마다 무작위로 오르내림(로그 랜덤워크 + 가끔 큰 점프). 3초 뒤부터 드물게 상장폐지(0배).
   공정성: 상장폐지까지 넣어도 언제 팔든 평균 1배가 되도록 맞추고, 팔 때 수수료 5%를 떼서 평균 약 0.95배(하우스 엣지).
   (시뮬레이션 20만 판: 끝까지 보유·3초·10초·무작위 시점 판매 모두 평균 약 1.00배, 상장폐지 약 10%) */
(() => {
  const { $, esc, won, digits, sign, store, api, msg } = F;
  const BOOTH = 'stock';
  const DEF = { min: 5000, max: 50000 };
  let cfg = Object.assign({}, DEF, store.get('sk_cfg', {}));
  const STEPS = ['카드 확인', '베팅', '거래', '결과'];
  const TICKS = 150, TICK_MS = 100;       // 15초, 0.1초마다
  const SAFE = 30;                        // 처음 3초는 상장폐지 없음
  const SIG = 0.065;                      // 한 번에 흔들리는 정도(격하게)
  const JUMP_P = 0.02, JA = 0.12, JB = 0.3; // 가끔 뉴스처럼 크게 튐
  const CRASH_P = 0.10;                   // 한 판에서 상장폐지될 확률
  const CAP = 10;                         // 상한가
  const FEE = 0.05;                       // 팔 때 수수료

  function rand() { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; }
  function gauss() { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  /* 15초 동안의 배율을 미리 정해 둠 (index 0 = 시작 1.00배, 상장폐지면 마지막 값이 0) */
  function makePath() {
    if (window.__skPath) return window.__skPath.slice(); // 테스트용 고정 경로
    const lnJ = Math.log((1 - JUMP_P) + JUMP_P * ((Math.exp(JB) - Math.exp(JA)) + (Math.exp(-JA) - Math.exp(-JB))) / (2 * (JB - JA)));
    const h = 1 - Math.pow(1 - CRASH_P, 1 / (TICKS - SAFE));
    const p = [1]; let m = 1;
    for (let i = 1; i <= TICKS; i++) {
      const hz = i > SAFE ? h : 0;
      if (hz && rand() < hz) { p.push(0); break; }
      let x = SIG * gauss() - SIG * SIG / 2 - lnJ - Math.log(1 - hz);
      if (rand() < JUMP_P) x += (rand() < .5 ? -1 : 1) * (JA + rand() * (JB - JA));
      m = Math.min(CAP, Math.max(0.01, m * Math.exp(x)));
      p.push(Math.round(m * 10000) / 10000);
    }
    return p;
  }
  const r2 = m => Math.round(m * 100) / 100;
  const mx = m => r2(m).toFixed(2) + '배';
  const payOf = (bet, m) => Math.floor(bet * r2(m) * (1 - FEE) / 100) * 100;
  const sec = i => (i / 10).toFixed(1);

  let G = null, W = null, card = null, raf = 0;
  const render = h => { cancelAnimationFrame(raf); $('#skBoard').innerHTML = h };

  /* ---------- 차트 (SVG) ---------- */
  const PAD = 14, PADB = 30; // 아래쪽은 시간 눈금 자리
  function chart(path, upto, opt = {}) {
    const CW = opt.w || 600, CH = opt.h || 270; // 결과 화면은 넓게 그려서 글자가 커지지 않게
    const seen = path.slice(0, upto + 1);
    const top = Math.max(2, Math.ceil(Math.max(...seen) * 1.15 * 2) / 2);
    const X = i => (i / TICKS) * CW, Y = m => CH - PADB - (m / top) * (CH - PADB - PAD);
    const pts = seen.map((m, i) => `${X(i).toFixed(1)},${Y(m).toFixed(1)}`).join(' ');
    const last = seen[seen.length - 1], li = seen.length - 1;
    const dead = last === 0;
    let marks = '';
    if (opt.sold != null) {
      const sx = X(opt.sold), sy = Y(path[opt.sold]);
      marks += `<line class="cs" x1="${sx}" y1="${PAD}" x2="${sx}" y2="${CH - PADB}"/><circle class="cso" cx="${sx}" cy="${sy}" r="7"/>
      <text class="ct" x="${Math.min(sx + 10, CW - 120)}" y="${Math.max(sy - 12, 26)}">판 시점 ${mx(path[opt.sold])}</text>`;
    }
    if (opt.peak) {
      const pi = seen.indexOf(Math.max(...seen)), px = X(pi), py = Y(seen[pi]);
      if (pi !== opt.sold) marks += `<circle class="cpk" cx="${px}" cy="${py}" r="5"/><text class="ct dim" x="${Math.min(px + 8, CW - 110)}" y="${Math.max(py - 10, 26)}">최고 ${mx(seen[pi])}</text>`;
    }
    if (dead) marks += `<text class="ct bad" x="${Math.min(X(li) + 8, CW - 80)}" y="${CH - PADB - 10}">상장폐지</text>`;
    return `<svg class="chart" viewBox="0 0 ${CW} ${CH}" role="img" aria-label="배율 그래프, 지금 ${mx(last)}">
      ${grid(top, Y, CW)}${[0, 5, 10, 15].map(t => `<text class="cx" x="${X(t * 10)}" y="${CH - 8}" text-anchor="${t === 0 ? 'start' : t === 15 ? 'end' : 'middle'}">${t}초</text>`).join('')}
      <line class="cb" x1="0" y1="${Y(1)}" x2="${CW}" y2="${Y(1)}"/><text class="cl" x="${CW - 4}" y="${Y(1) - 6}" text-anchor="end">시작 1.00배</text>
      <text class="cl" x="4" y="${PAD + 12}">${top}배</text>
      ${seen.length > 1 ? `<polygon class="ca" points="0,${CH - PADB} ${pts} ${X(li)},${CH - PADB}"/><polyline class="cp" points="${pts}"/>` : ''}
      ${marks}
      ${opt.dot !== false ? `<circle class="cd ${last >= 1 ? 'up' : 'down'}" cx="${X(li)}" cy="${Y(last)}" r="6"/>` : ''}
    </svg>`;
  }

  /* 배율 눈금선: 1배마다(크게 오르면 2배마다) 아주 옅게 */
  function grid(top, Y, CW) {
    const step = top > 6 ? 2 : 1; let h = '';
    for (let k = step; k < top; k += step) if (k !== 1) h += `<line class="cg" x1="0" y1="${Y(k)}" x2="${CW}" y2="${Y(k)}"/>`;
    return h + `<line class="cg" x1="0" y1="${Y(0)}" x2="${CW}" y2="${Y(0)}"/>`;
  }
  /* 거래 규칙 (펠트에 인쇄된 표) */
  const rulePanel = () => `<aside class="panel"><h3>거래 규칙</h3><p>건 돈 × 판 순간의 배율에서 수수료를 빼고 돌려받아요.</p>
<ul class="odds"><li><span>처음 배율</span><b>1.00배</b></li><li><span>거래 시간</span><b>15초</b></li><li><span>15초까지 안 팔면</span><b>15초째 배율로 판매</b></li><li><span>상장폐지되면</span><b>0배</b></li><li><span>상한가</span><b>${CAP}배</b></li><li><span>팔 때 수수료</span><b>${FEE * 100}%</b></li></ul></aside>`;

  /* ---------- 미지급 복구 ---------- */
  function paintBanner() {
    if (F.current !== BOOTH) return;
    const un = store.get('sk_unsent', []);
    $('#banner').innerHTML = un.length ? `<div class="banner"><span>지갑에 아직 넣지 못한 돈이 ${un.length}건 있어요: ${un.map(u => `${esc(u.id)}번 ${won(u.amount)}원`).join(', ')}</span><button class="btn" id="skUnsent">다시 보내기</button></div>` : '';
    if (un.length) $('#skUnsent').onclick = async () => {
      const left = []; for (const u of un) { const r = await api('payout', u); if (!r.ok && r.code !== 'NO_PLAY') left.push(u); }
      store.set('sk_unsent', left); paintBanner();
    };
  }
  /* 거래 도중 화면이 새로 고쳐졌을 때: 이미 정해진 경로대로 정산 (판 기록이 있으면 그 값, 없으면 끝까지 보유) */
  function settleActive(act) {
    const p = act.path, end = p.length - 1;
    const i = act.sold != null ? act.sold : end;
    return { i, m: p[i], pay: p[i] === 0 ? 0 : payOf(act.total, p[i]) };
  }

  /* ---------- 1. 카드 확인 ---------- */
  function intro(note) {
    G = null; W = null;
    const act = store.get('sk_active', null);
    const lim = F.state.limits[BOOTH] || 1;
    render(`${F.flow(STEPS, 0)}<div class="stage"><div>
      <h2 class="title">배율 주식</h2>
      <p class="sub">15초 동안 무작위로 움직이는 주식을 언제 팔지 정하는 게임이에요. 한 사람당 ${lim}번까지 할 수 있어요.</p>
      ${F.howto([
        '걸 돈을 정하면 그 돈으로 주식을 사요. 처음 배율은 1.00배예요.',
        '15초 동안 배율이 오르내려요. 원할 때 지금 팔기를 누르면 그 순간 배율로 돌려받아요.',
        '끝까지 안 팔면 15초째 배율로 팔려요. 가끔 상장폐지돼서 0배가 되기도 해요.'])}
      ${act ? `<div class="banner" style="margin:0 0 16px"><span>끝나지 않은 거래가 있어요: ${esc(act.id)}번 ${esc(act.nickname)} · ${won(act.total)}원</span><button class="btn" id="skFix">${act.path ? '결과대로 정산하기' : '건 돈 돌려주기'}</button></div>` : ''}
      ${F.todo('운영진이 참가 카드의 QR을 찍으면 시작해요.')}
      <div class="cardin" data-card="stock"></div>
      <div id="skMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>
    </div>${rulePanel()}</div>`);
    card = F.cardInput('stock', lookup);
    card.focus();
    if (act) $('#skFix').onclick = async e => {
      e.target.disabled = true;
      const s = act.path ? settleActive(act) : { pay: act.total };
      const memo = act.path ? `배율 주식 · 중단 후 정산 ${s.m === 0 ? '상장폐지' : mx(s.m)}` : '게임 중단 · 걸린 돈 환불';
      const r = await api('payout', { id: act.id, playId: act.playId, amount: s.pay, memo });
      if (r.ok || r.code === 'NO_PLAY') {
        store.del('sk_active'); if (act.path) logPlay({ id: act.id, n: act.nickname, bet: act.total, pay: s.pay, o: s.m === 0 ? '상장폐지' : mx(s.m) });
        intro(`${act.id}번에 ${won(s.pay)}원을 넣었어요.`);
      } else { e.target.disabled = false; msg($('#skMsg'), 'err', r.msg); }
    };
  }

  async function lookup(id) {
    msg($('#skMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('wallet', { id });
    if (!r.ok) { msg($('#skMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    const w = r.wallet, left = F.playsLeft(BOOTH, r.played);
    if (w.settled) { msg($('#skMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 최종 정산을 마쳤어요.`); card.clear(); return; }
    if (r.pending.some(p => p.booth === BOOTH)) { msg($('#skMsg'), 'err', `${w.id}번 카드로 진행 중인 배율 주식이 있어요. 관리 화면에서 확인해 주세요.`); card.clear(); return; }
    if (left <= 0) { msg($('#skMsg'), 'err', `${w.id}번 ${w.nickname} 님은 배율 주식을 ${F.state.limits[BOOTH]}번 모두 했어요. 다른 게임에 참여해 주세요.`); card.clear(); return; }
    if (w.balance < cfg.min) { msg($('#skMsg'), 'err', `지갑에 ${won(w.balance)}원이 있어요. 최소 ${won(cfg.min)}원은 있어야 참여할 수 있어요.`); card.clear(); return; }
    W = w; W.left = left; betScreen();
  }

  /* ---------- 2. 베팅 ---------- */
  function betScreen() {
    const max = Math.floor(Math.min(cfg.max, W.balance) / 1000) * 1000;
    const presets = [5000, 10000, 20000, 30000, 50000, 100000].filter(v => v >= cfg.min && v <= max);
    let bet = 0;
    render(`<div class="toprow">${F.flow(STEPS, 1)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번${F.playsTag(BOOTH, W.left)}</span></div><div class="stage"><div>
      <h2 class="title">얼마어치 살까요?</h2>
      <p class="sub">${esc(W.nickname)} 님(${esc(W.id)}번) 지갑에 <b>${won(W.balance)}원</b>이 있어요.</p>
      ${F.coins(presets, max > (presets[presets.length - 1] || 0) ? max : 0)}
      <div class="money"><input id="skBv" inputmode="numeric" autocomplete="off" placeholder="직접 입력" aria-label="걸 금액"><span>원</span></div>
      <p class="note" id="skBmsg">${won(cfg.min)}원부터 ${won(max)}원까지, 1,000원 단위로 걸 수 있어요.</p>
      <div id="skErr"></div>
      <div class="btns"><button class="btn primary" id="skGo">이 금액으로 주식 사기</button><button class="btn ghost" id="skCancel">취소</button></div>
    </div>${rulePanel()}</div>`);
    const bv = $('#skBv'), go = $('#skGo'), chips = document.querySelectorAll('#skBoard .chip');
    const valid = () => bet >= cfg.min && bet <= max && bet % 1000 === 0;
    const set = v => { bet = v; const ok = valid(); if (ok) $('#skErr').innerHTML = '';
      $('#skBmsg').textContent = v && !ok ? `${won(cfg.min)}원부터 ${won(max)}원 사이로, 1,000원 단위로 적어 주세요.` : `${won(cfg.min)}원부터 ${won(max)}원까지, 1,000원 단위로 걸 수 있어요.`;
      chips.forEach(c => c.setAttribute('aria-pressed', +c.dataset.b === v)) };
    chips.forEach(c => c.onclick = () => { bv.value = won(+c.dataset.b); set(+c.dataset.b); kp.classList.add('hide') });
    bv.oninput = () => { const d = digits(bv.value); bv.value = d ? won(d) : ''; set(d) };
    const kp = F.numpad(bv, { money: true, maxLen: 9, compact: true }); kp.classList.add('hide');
    bv.addEventListener('focus', () => kp.classList.remove('hide'));
    bv.addEventListener('click', () => kp.classList.remove('hide'));
    $('#skCancel').onclick = () => intro();
    go.onclick = async () => {
      if (!valid()) { msg($('#skErr'), 'err', bet ? `${won(cfg.min)}원부터 ${won(max)}원 사이로, 1,000원 단위로 적어 주세요.` : '먼저 칩을 고르거나 금액을 적어 주세요.'); return; }
      go.disabled = true; msg($('#skErr'), 'wait', '지갑에서 돈을 빼는 중…');
      const r = await api('bet', { id: W.id, booth: BOOTH, amount: bet });
      if (!r.ok) { msg($('#skErr'), 'err', r.msg); go.disabled = false; return; }
      W.balance = r.balance;
      G = { bet, playId: r.playId, path: null, sold: null, i: 0 };
      store.set('sk_active', { id: W.id, nickname: W.nickname, playId: r.playId, total: bet, path: null, sold: null });
      ready();
    };
  }

  /* ---------- 3. 거래 ---------- */
  const head = () => `<div class="toprow">${F.flow(STEPS, 2)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번 · ${won(G.bet)}원어치 샀어요${F.playsTag(BOOTH, W.left)}</span></div>`;
  function tradeHtml() {
    return `${head()}<div class="trade">
      <div class="ticker" id="skChart">${chart([1], 0)}</div>
      <div class="tside">
        <p class="tlab">지금 배율</p>
        <div class="bignum up" id="skNum">1.00배</div>
        <p class="tpay" id="skPay">지금 팔면 <b>${won(payOf(G.bet, 1))}원</b></p>
        <div class="timer"><span id="skTime">15.0초 남음</span><i><b id="skBar"></b></i></div>
        <button class="btn primary sell" id="skBtn">거래 시작</button>
        <p class="note" id="skNote">시작하면 15초 동안 배율이 움직여요. 팔 때 수수료 ${FEE * 100}%를 빼고 돌려받아요.</p>
      </div></div>`;
  }
  function ready() {
    render(tradeHtml());
    const btn = $('#skBtn');
    btn.onclick = () => { btn.onclick = null; countdown() };
    btn.focus();
  }
  function countdown() {
    const btn = $('#skBtn'), num = $('#skNum');
    btn.disabled = true; btn.textContent = '곧 시작해요';
    $('#skNote').textContent = '배율이 움직이기 시작하면 원할 때 지금 팔기를 누르세요.';
    let n = 3; num.textContent = n; num.className = 'bignum count';
    const t = setInterval(() => { n--; if (n > 0) { num.textContent = n; return } clearInterval(t); start(); }, 650);
  }
  function start() {
    G.path = makePath(); G.t0 = performance.now(); G.i = 0; G.end = G.path.length - 1;
    const act = store.get('sk_active', {}); act.path = G.path; store.set('sk_active', act);
    const btn = $('#skBtn');
    btn.textContent = '지금 팔기'; btn.disabled = false;
    btn.onclick = sell;
    $('#skNote').textContent = '안 누르면 15초째 배율로 자동으로 팔려요.';
    paint(0);
    loop();
  }
  function loop() {
    const i = Math.min(G.end, Math.floor((performance.now() - G.t0) / TICK_MS));
    if (i !== G.i) { G.i = i; paint(i); }
    if (i >= G.end) { finishRun(); return; }
    raf = requestAnimationFrame(loop);
  }
  function paint(i) {
    const m = G.path[i];
    $('#skChart').innerHTML = chart(G.path, i, { sold: G.sold });
    const left = Math.max(0, (TICKS - i) / 10);
    $('#skTime').textContent = `${left.toFixed(1)}초 남음`;
    $('#skBar').style.width = `${(1 - i / TICKS) * 100}%`;
    if (G.sold != null) return; // 판 뒤에는 그래프만 계속 그려서 '들고 있었다면'을 보여 줌
    const num = $('#skNum');
    num.textContent = m === 0 ? '0배' : mx(m);
    num.className = 'bignum ' + (m >= 1 ? 'up' : 'down');
    $('#skPay').innerHTML = m === 0 ? '상장폐지됐어요' : `지금 팔면 <b>${won(payOf(G.bet, m))}원</b>`;
  }
  function sell() {
    if (G.sold != null || G.i >= G.end && G.path[G.end] === 0) return;
    const i = G.i, m = G.path[i];
    if (m === 0) return;
    G.sold = i;
    const act = store.get('sk_active', {}); act.sold = i; store.set('sk_active', act);
    const btn = $('#skBtn'); btn.disabled = true; btn.textContent = `${sec(i)}초에 ${mx(m)}로 팔았어요`;
    $('#skNum').textContent = mx(m); $('#skNum').className = 'bignum sold';
    $('#skPay').innerHTML = `돌려받을 돈 <b>${won(payOf(G.bet, m))}원</b>`;
    $('#skNote').textContent = '그래프는 끝까지 계속 움직여요. 계속 들고 있었다면 어땠을지 지켜보세요.';
    $('#skBoard .tlab').textContent = '판 배율';
  }
  function finishRun() {
    cancelAnimationFrame(raf);
    const dead = G.path[G.end] === 0;
    const btn = $('#skBtn');
    if (G.sold == null) { btn.disabled = true; btn.textContent = dead ? '상장폐지됐어요' : '15초가 지나 자동으로 팔렸어요'; }
    setTimeout(resolve, 1100);
  }

  /* ---------- 4. 결과 ---------- */
  async function resolve() {
    const p = G.path, end = G.end, dead = p[end] === 0;
    const auto = G.sold == null;
    const i = auto ? end : G.sold, m = p[i];
    const pay = m === 0 ? 0 : payOf(G.bet, m), net = pay - G.bet;
    const peak = Math.max(...p), pi = p.indexOf(peak);
    const how = m === 0 ? `${sec(end)}초에 상장폐지됐어요. 주식이 휴지 조각이 돼서 돌려받는 돈이 없어요.`
      : auto ? `끝까지 들고 있어서 15초째 배율 ${mx(m)}로 팔렸어요.`
      : `${sec(i)}초에 ${mx(m)}로 팔았어요.`;
    const after = auto ? '' : dead ? `판 뒤 ${sec(end)}초에 상장폐지됐어요. 팔기를 잘했어요.`
      : r2(p[end]) > r2(m) ? `판 뒤에 더 올라서 15초째에는 ${mx(p[end])}였어요.`
      : r2(p[end]) < r2(m) ? `판 뒤에 떨어져서 15초째에는 ${mx(p[end])}였어요. 잘 팔았어요.` : `15초째에도 ${mx(p[end])}였어요.`;
    const memo = `배율 주식 · ${m === 0 ? '상장폐지' : `${auto ? '자동 판매' : sec(i) + '초 판매'} ${mx(m)}`}`;
    const pages = [
      { h: '랜덤워크', html: '<p>이 게임의 배율은 매 순간 무작위로 움직여요. 지금까지 오른 흐름을 보고 다음 움직임을 맞힐 수는 없어요.</p><p>실제 주가도 짧은 시간에는 이와 비슷하게 움직여요.</p>' },
      { h: '언제 팔아도 평균은 같아요', html: '<p>일찍 팔든 끝까지 들고 있든, 평균적으로는 건 돈의 약 95%를 돌려받도록 만들었어요. 나머지 5%는 수수료예요.</p><p>카지노가 결국 돈을 버는 이유(하우스 엣지)와 같아서, 파는 타이밍으로는 평균을 바꿀 수 없어요.</p>' },
      { h: '처분 효과', html: '<p>오르면 이익을 놓칠까 봐 빨리 팔고, 내리면 본전이 될 때까지 버티고 싶어져요.</p><p>실제 투자자들에게서도 자주 나타나는 습관이에요. 이번에 나는 어땠는지 떠올려 보세요.</p>' },
      { h: '사후 확신 편향', html: `<p>그래프 전체를 보고 나면 "최고점(${mx(peak)})에서 팔았어야지" 싶지만, 그 순간에는 앞으로 어떻게 될지 알 수 없었어요.</p><p>결과를 알고 나서 "그럴 줄 알았어"라고 느끼는 마음이에요.</p>` }];
    if (dead) pages.push({ h: '상장폐지와 분산 투자', html: '<p>회사에 큰 문제가 생기면 주식이 거래소에서 퇴출되고 가치가 거의 0이 될 수 있어요.</p><p>한 종목에 모든 돈을 넣으면 위험한 이유예요. 여러 곳에 나눠 투자하는 것을 분산 투자라고 해요.</p>' });
    render(`<div class="toprow">${F.flow(STEPS, 3)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번${F.playsTag(BOOTH, W.left)}</span></div>
    <div class="rgrid">
      <div class="rmain">
        <div class="result"><p class="lab">${esc(W.nickname)} 님이 돌려받는 돈</p><div class="amt">${won(pay)}원</div></div>
        <p class="rsub">${how} ${after}</p>
        ${F.strip([['산 금액', won(G.bet) + '원'], ['판 배율', m === 0 ? '0배' : mx(m)], ...(m === 0 ? [] : [['수수료 ' + FEE * 100 + '%', '−' + won(Math.round(G.bet * r2(m)) - pay) + '원']]), ['손익', sign(net) + '원', net >= 0 ? 'okc' : 'badc']])}
        <p class="paystate" id="skPayState"><span class="spinner"></span>지갑에 넣는 중</p>
        <div class="ticker">${chart(p, end, Object.assign({ sold: auto ? null : i, peak: true, dot: false }, innerWidth < innerHeight ? { w: 800, h: 240 } : { w: 660, h: 240 }))}</div>
      </div>
      ${F.explainer(pages)}
    </div>
    ${F.againBtns('sk')}`);
    logPlay({ id: W.id, n: W.nickname, bet: G.bet, pay, o: m === 0 ? '상장폐지' : `${auto ? '자동' : sec(i) + '초'} ${mx(m)}` });
    const req = { id: W.id, playId: G.playId, amount: pay, memo };
    const r = await api('payout', req);
    store.del('sk_active');
    if (r.ok) $('#skPayState').textContent = `지갑에 넣었어요 · 잔액 ${won(r.balance)}원 · ${Math.max(0, W.left - 1)}번 남음`;
    else { const un = store.get('sk_unsent', []); un.push(req); store.set('sk_unsent', un); $('#skPayState').textContent = `아직 못 넣었어요 (${r.msg}). 위쪽 안내에서 다시 보낼 수 있어요.`; paintBanner(); }
    F.setAgain('sk', { ok: r.ok, left: W.left - 1, balance: r.balance, min: cfg.min, onRetry: () => { const id = W.id; intro(); lookup(id); }, onNext: () => intro() });
  }

  /* ---------- 부스 기록 ---------- */
  function logPlay(x) { const log = store.get('sk_log', []); log.unshift(Object.assign({ t: Date.now() }, x)); store.set('sk_log', log.slice(0, 300)); drawLog(); }
  function drawLog() {
    if (!$('#skSum')) return;
    const log = store.get('sk_log', []);
    const tb = log.reduce((s, x) => s + x.bet, 0), tp = log.reduce((s, x) => s + x.pay, 0), bal = tb - tp;
    $('#skSum').innerHTML = `<div><small>진행한 판</small><b>${log.length}판</b></div><div><small>부스 손익</small><b class="${bal >= 0 ? 'okc' : 'badc'}">${sign(bal)}</b></div>
    <div><small>받은 돈</small><b>${won(tb)}</b></div><div><small>돌려준 돈</small><b>${won(tp)}</b></div>`;
    $('#skLog').innerHTML = log.length ? log.slice(0, 30).map(x => { const d = x.pay - x.bet; return `<li><span class="n">${esc(x.id)}번 ${esc(x.n)}</span><span class="s ${d >= 0 ? 'okc' : 'badc'}">${sign(d)}</span><small><span>${F.fmtTime(x.t)} · ${esc(x.o)}</span></small></li>` }).join('')
      : '<li class="muted" style="display:block">아직 진행한 판이 없어요.</li>';
  }

  F.views.stock = {
    init() {},
    show() { paintBanner(); drawLog(); if (!G) intro(); },
    settings: {
      fill(def) { const a = def ? DEF : cfg; $('#sSkMin').value = won(a.min); $('#sSkMax').value = won(a.max); },
      save() {
        const mn = digits($('#sSkMin').value), mx2 = digits($('#sSkMax').value);
        if (!mn || mx2 < mn) return '최대 베팅이 최소 베팅보다 커야 해요.';
        cfg = { min: mn, max: mx2 }; store.set('sk_cfg', cfg); if (!G) intro();
        return '저장했어요. 다음 참가자부터 적용돼요.';
      }
    },
    _test: { makePath, payOf }
  };
})();
