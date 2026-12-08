/* 경제사 타이머: 카드 확인 → 사건 고르기(= 목표 시간 먼저 제시) → 걸 돈 → 스톱워치 → 결과
   연도가 곧 목표 시간: 1997년 → 19초 97, 2008년 → 20초 08.
   오차는 화면에 보이는 숫자(0.01초 단위, 스톱워치처럼 버림) 기준. 멈춤은 손가락이 닿는 순간(pointerdown)으로 잼. */
(() => {
  const { $, esc, won, digits, sign, store, api, msg } = F;
  const BOOTH = 'timer';
  const DEF = { min: 5000, max: 50000, blind: 10, bands: '0.05, 5\n0.15, 3\n0.4, 2\n0.8, 1\n1.5, 0.5' };
  let cfg = Object.assign({}, DEF, store.get('tm_cfg', {})); delete cfg.hide; delete cfg.fade;
  const STEPS = ['카드 확인', '사건 고르기', '걸 돈', '타이머', '결과'];
  const LIMIT_S = 30; // 30초가 지나도 안 멈추면 시간 초과
  const EVENTS = [
    { y: 1347, name: '흑사병', tag: '세계', story: ['흑사병이 유럽에 퍼져 인구의 3분의 1 넘게 목숨을 잃었어요. 일할 사람이 크게 줄자 농민과 노동자의 임금이 올랐어요.', '영주들이 법으로 임금을 묶으려 하자 반란이 일어나기도 했어요. 노동 공급이 줄면 임금이 오르는 수요와 공급의 예로 자주 쓰여요.'] },
    { y: 1545, name: '포토시 은광 발견', tag: '세계', story: ['남아메리카(지금의 볼리비아) 포토시에서 거대한 은광이 발견돼, 엄청난 양의 은이 스페인을 거쳐 유럽으로 흘러들었어요.', '돈으로 쓰이던 은이 많아지자 유럽 물가가 100여 년에 걸쳐 몇 배로 올랐어요. 이를 가격 혁명이라고 하고, 은이 늘어난 것이 큰 원인 중 하나로 꼽혀요.'] },
    { y: 1602, name: '동인도회사 설립', tag: '세계', story: ['네덜란드에서 여러 사람이 돈을 모아 동인도회사를 세우고, 회사의 지분(주식)을 누구나 사고팔 수 있게 했어요. 최초의 주식회사로 꼽혀요.', '이 주식을 거래하려고 암스테르담에 증권거래소가 생겼어요. 오늘날 주식시장의 시작이에요.'] },
    { y: 1637, name: '튤립 파동', tag: '세계', story: ['네덜란드에서 튤립 알뿌리 값이 치솟아, 희귀한 알뿌리 하나가 집 한 채 값에 거래됐다는 이야기가 전해져요. 1637년 2월 값이 갑자기 무너졌어요.', '첫 투기 거품으로 자주 소개되지만, 실제 피해는 알려진 것보다 작았다는 연구도 있어요.'] },
    { y: 1694, name: '잉글랜드 은행 설립', tag: '세계', story: ['전쟁 비용이 필요한 영국 정부에 돈을 빌려주려고 잉글랜드 은행이 세워졌어요.', '나중에 지폐를 발행하고 금리를 정하는 중앙은행의 본보기가 됐어요. 한국은행도 같은 일을 해요.'] },
    { y: 1776, name: '국부론 출간', tag: '세계', story: ['애덤 스미스가 쓴 책으로, 사람들이 각자 이익을 좇아도 시장의 보이지 않는 손이 사회 전체를 이롭게 할 수 있다고 설명했어요.', '일을 나눠 맡으면(분업) 훨씬 많이 만들 수 있다는 핀 공장 이야기로도 유명해요. 경제학의 출발점으로 꼽혀요.'] },
    { y: 1817, name: '비교우위 이론', tag: '세계', story: ['데이비드 리카도가 나라마다 상대적으로 더 잘 만드는 물건에 집중해 서로 바꾸면 모두 이득이라는 비교우위 이론을 내놓았어요.', '영국의 옷감과 포르투갈의 포도주 예가 유명해요. 오늘날 자유무역을 설명하는 기본 생각이에요.'] },
    { y: 1876, name: '강화도 조약', tag: '한국', story: ['조선이 일본과 맺은 조약으로, 부산을 비롯한 항구를 열고 외국과 본격적으로 무역을 하게 됐어요.', '일본에 유리한 불평등 조약이었어요. 이후 쌀이 일본으로 많이 빠져나가 쌀값이 오르기도 했어요.'] },
    { y: 1913, name: '미국 연준 설립', tag: '세계', story: ['잦은 금융 공황을 막으려고 미국의 중앙은행인 연방준비제도(연준)가 만들어졌어요.', '지금도 연준이 금리를 올리거나 내리면 한국을 비롯한 전 세계 주가와 환율이 함께 움직여요.'] },
    { y: 1929, name: '대공황', tag: '세계', story: ['미국 주식시장이 폭락하면서 시작된 세계적인 불황이에요. 은행이 줄줄이 문을 닫고, 미국에서는 일하고 싶어도 일자리가 없는 사람이 네 명 중 한 명꼴이 됐어요.', '이때의 경험으로 나라가 경기에 적극적으로 나서야 한다는 생각(케인스 경제학)이 널리 퍼졌어요.'] },
    { y: 1962, name: '경제개발 5개년 계획', tag: '한국', story: ['정부가 5년 단위로 목표를 세워 공장과 발전소, 도로를 짓고 수출을 늘리기 시작한 계획이에요. 1962년에 제1차 계획이 시작됐어요.', '이후 여러 차례 이어지면서 한국이 농업 중심 나라에서 공업 중심 나라로 바뀌는 바탕이 됐어요.'] },
    { y: 1971, name: '닉슨 쇼크', tag: '세계', story: ['제2차 세계대전 뒤 미국은 달러를 금으로 바꿔 주기로 약속했고, 다른 나라 돈은 달러에 묶여 있었어요(브레턴우즈 체제).', '1971년 닉슨 대통령이 이 약속을 멈추면서 체제가 무너졌고, 몇 년 뒤부터 지금처럼 환율이 시장에서 정해지는 시대가 열렸어요.'] },
    { y: 1973, name: '1차 석유 파동', tag: '세계', story: ['중동 산유국들이 석유 생산을 줄이면서 유가가 몇 달 만에 약 네 배로 뛰었어요.', '물가는 치솟는데 경기는 나빠지는 스태그플레이션이 찾아왔어요. 석유를 전부 수입하던 한국도 큰 타격을 받았어요.'] },
    { y: 1997, name: 'IMF 외환위기', tag: '한국', story: ['나라에 달러가 바닥나 외국에 진 빚을 갚지 못할 위기에 처하자, 한국은 국제통화기금(IMF)에서 돈을 빌렸어요.', '기업이 연이어 무너지고 실업자가 크게 늘었어요. 국민들이 집에 있던 금을 내놓은 금 모으기 운동이 이때 일이에요.'] },
    { y: 2008, name: '글로벌 금융위기', tag: '세계', story: ['미국에서 갚을 능력이 부족한 사람들에게 내준 주택 대출(서브프라임)이 대거 부실해지면서, 큰 투자은행 리먼 브라더스가 파산했어요.', '위기는 금융으로 얽힌 전 세계로 번졌고, 각국은 금리를 크게 내리고 돈을 풀었어요.'] },
    { y: 2020, name: '코로나19 경제 충격', tag: '세계', story: ['감염을 막으려고 가게와 공장이 문을 닫고 사람들이 이동을 멈추자 경제가 갑자기 얼어붙었어요.', '각국은 재난지원금을 주고 돈을 크게 풀었어요. 이 돈이 나중에 높은 물가로 이어지기도 했어요.'] },
  ];
  const tcs = y => y; // 1997 → 1997 (=19.97초를 0.01초 단위로)
  const fmt = cs => (Math.floor(cs / 100)).toString().padStart(2, '0') + '.' + (cs % 100).toString().padStart(2, '0');
  const parseBands = t => String(t).split(/\n+/).map(l => l.split(',').map(x => parseFloat(x))).filter(a => a.length >= 2 && isFinite(a[0]) && isFinite(a[1]) && a[0] >= 0).map(([e, x]) => ({ e, x })).sort((a, b) => a.e - b.e);
  const multOf = errS => { for (const b of parseBands(cfg.bands)) if (errS <= b.e + 1e-9) return b.x; return 0; };
  const bandLabel = e => e === 0 ? '0.00초 (똑같이)' : `±${e.toFixed(2)}초 이내`;

  let G = null, W = null, card = null, raf = 0;
  const render = h => { cancelAnimationFrame(raf); $('#tmBoard').innerHTML = h };

  const payPanel = (hl) => `<aside class="panel"><h3>오차별 배율</h3><p>멈춘 시간과 목표 시간의 차이에 따라 건 돈의 몇 배를 돌려받아요.</p>
<ul class="odds">${parseBands(cfg.bands).map(b => `<li${hl != null && hl === b.e ? ' class="me"' : ''}><span>${bandLabel(b.e)}</span><b>${b.x}배</b></li>`).join('')}<li${hl === -1 ? ' class="me"' : ''}><span>그보다 크면</span><b>0배</b></li></ul></aside>`;

  /* ---------- 미지급 복구 ---------- */
  function paintBanner() {
    if (F.current !== BOOTH) return;
    const un = store.get('tm_unsent', []);
    $('#banner').innerHTML = un.length ? `<div class="banner"><span>지갑에 아직 넣지 못한 돈이 ${un.length}건 있어요: ${un.map(u => `${esc(u.id)}번 ${won(u.amount)}원`).join(', ')}</span><button class="btn" id="tmUnsent">다시 보내기</button></div>` : '';
    if (un.length) $('#tmUnsent').onclick = async () => {
      const left = []; for (const u of un) { const r = await api('payout', u); if (!r.ok && r.code !== 'NO_PLAY') left.push(u); }
      store.set('tm_unsent', left); paintBanner();
    };
  }

  /* ---------- 1. 카드 확인 ---------- */
  function intro(note) {
    G = null; W = null;
    const act = store.get('tm_active', null);
    const lim = F.state.limits[BOOTH] || 1;
    render(`${F.flow(STEPS, 0)}<div class="stage"><div>
      <h2 class="title">경제사 타이머</h2>
      <p class="sub">경제사 사건이 일어난 해를 스톱워치로 맞히는 게임이에요. 1997년이면 19초&nbsp;97에 멈추면 돼요. 한 사람당 ${lim}번까지 할 수 있어요.</p>
      ${F.howto([
        '맞힐 사건을 먼저 골라요. 그 사건의 연도가 목표 시간이 돼요.',
        cfg.blind > 0 ? `걸 돈을 정하고 시작을 누르면 스톱워치가 돌아가요. 숫자는 점점 옅어지다가 목표 ${cfg.blind}초 전에 사라져요.` : '걸 돈을 정하고 시작을 누르면 스톱워치가 돌아가요.',
        `${cfg.blind > 0 ? '마지막 ' + cfg.blind + '초는 머릿속으로 세어 ' : ''}목표 시간에 맞춰 멈춤을 눌러요. 차이가 작을수록 많이 돌려받아요.`])}
      ${act ? `<div class="banner" style="margin:0 0 16px"><span>끝나지 않은 게임이 있어요: ${esc(act.id)}번 ${esc(act.nickname)} · ${won(act.total)}원</span><button class="btn" id="tmFix">${act.started ? '결과대로 정산하기' : '건 돈 돌려주기'}</button></div>` : ''}
      ${F.todo('운영진이 참가 카드의 QR을 찍으면 시작해요.')}
      <div class="cardin" data-card="timer"></div>
      <div id="tmMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>
    </div>${payPanel()}</div>`);
    card = F.cardInput('timer', lookup);
    card.focus();
    if (act) $('#tmFix').onclick = async e => {
      e.target.disabled = true;
      // 시작한 뒤 화면이 새로 고쳐졌으면: 멈춘 기록이 있으면 그대로, 없으면 시간 초과(0배)
      let pay = act.total, memo = '게임 중단 · 걸린 돈 환불';
      if (act.started) {
        const ev = EVENTS.find(x => x.y === act.y);
        if (act.stopCs != null) { const err = Math.abs(act.stopCs - tcs(act.y)) / 100; pay = Math.round(act.total * multOf(err) / 100) * 100; memo = `경제사 타이머 · ${ev.y} ${ev.name} · ${fmt(act.stopCs)}초 (중단 후 정산)`; }
        else { pay = 0; memo = `경제사 타이머 · ${ev.y} ${ev.name} · 시간 초과 (중단 후 정산)`; }
      }
      const r = await api('payout', { id: act.id, playId: act.playId, amount: pay, memo });
      if (r.ok || r.code === 'NO_PLAY') { store.del('tm_active'); intro(`${act.id}번에 ${won(pay)}원을 넣었어요.`); }
      else { e.target.disabled = false; msg($('#tmMsg'), 'err', r.msg); }
    };
  }

  async function lookup(id) {
    msg($('#tmMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('wallet', { id });
    if (!r.ok) { msg($('#tmMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    const w = r.wallet, left = F.playsLeft(BOOTH, r.played);
    if (w.settled) { msg($('#tmMsg'), 'err', `${w.id}번 ${w.nickname} 님은 이미 최종 정산을 마쳤어요.`); card.clear(); return; }
    if (r.pending.some(p => p.booth === BOOTH)) { msg($('#tmMsg'), 'err', `${w.id}번 카드로 진행 중인 경제사 타이머가 있어요. 관리 화면에서 확인해 주세요.`); card.clear(); return; }
    if (left <= 0) { msg($('#tmMsg'), 'err', `${w.id}번 ${w.nickname} 님은 경제사 타이머를 ${F.state.limits[BOOTH]}번 모두 했어요. 다른 게임에 참여해 주세요.`); card.clear(); return; }
    if (w.balance < cfg.min) { msg($('#tmMsg'), 'err', `지갑에 ${won(w.balance)}원이 있어요. 최소 ${won(cfg.min)}원은 있어야 참여할 수 있어요.`); card.clear(); return; }
    W = w; W.left = left; G = { y: null }; pickScreen();
  }

  /* ---------- 2. 사건 고르기 (목표 시간 먼저 제시) ---------- */
  function pickScreen() {
    render(`<div class="toprow">${F.flow(STEPS, 1)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번${F.playsTag(BOOTH, W.left)}</span></div>
      <h2 class="title">어떤 사건의 연도를 맞힐까요?</h2>
      <p class="sub" style="margin-bottom:12px">먼저 골라야 해요. 고른 사건의 연도가 목표 시간이 되고, 멈춘 뒤에는 바꿀 수 없어요.</p>
      <div class="evs" role="group" aria-label="경제사 사건">${EVENTS.map(ev => `<button type="button" class="ev${G.y === ev.y ? ' on' : ''}" data-y="${ev.y}" aria-pressed="${G.y === ev.y}">
        <span class="evy">${ev.y}</span><b>${esc(ev.name)}</b><small>${esc(ev.tag)} · 목표 ${fmt(tcs(ev.y))}초</small></button>`).join('')}</div>
      <div id="tmErr"></div>
      <div class="btns"><button class="btn primary" id="tmNext">다음</button><button class="btn ghost" id="tmCancel">취소</button></div>`);
    const paint = () => {
      document.querySelectorAll('#tmBoard .ev').forEach(c => { const on = +c.dataset.y === G.y; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
      const ev = EVENTS.find(x => x.y === G.y);
      if (ev) $('#tmErr').innerHTML = '';
    };
    document.querySelectorAll('#tmBoard .ev').forEach(c => c.onclick = () => { G.y = +c.dataset.y; paint(); });
    $('#tmCancel').onclick = () => intro();
    $('#tmNext').onclick = () => { if (!G.y) { msg($('#tmErr'), 'err', '먼저 사건을 하나 골라 주세요.'); return; } betScreen(); };
    paint();
  }

  /* ---------- 3. 얼마를 걸까요? ---------- */
  function betScreen() {
    const ev = EVENTS.find(x => x.y === G.y);
    const max = Math.floor(Math.min(cfg.max, W.balance) / 1000) * 1000;
    const presets = [5000, 10000, 20000, 30000, 50000, 100000].filter(v => v >= cfg.min && v <= max);
    let bet = 0;
    render(`<div class="toprow">${F.flow(STEPS, 2)}<span class="meta">${esc(W.nickname)} · ${ev.y} ${esc(ev.name)} · 목표 ${fmt(tcs(ev.y))}초${F.playsTag(BOOTH, W.left)}</span></div><div class="stage"><div>
      <h2 class="title">얼마를 걸까요?</h2>
      <p class="sub">${esc(W.nickname)} 님 지갑에 <b>${won(W.balance)}원</b>이 있어요.</p>
      ${F.coins(presets, max > (presets[presets.length - 1] || 0) ? max : 0)}
      <div class="money"><input id="tmBv" inputmode="numeric" autocomplete="off" placeholder="직접 입력" aria-label="걸 금액"><span>원</span></div>
      <p class="note">${won(cfg.min)}원부터 ${won(max)}원까지, 1,000원 단위로 걸 수 있어요.</p>
      <div id="tmErr"></div>
      <div class="btns"><button class="btn primary" id="tmGo">이 금액으로 걸기</button><button class="btn ghost" id="tmBack">다시 고르기</button></div>
    </div>${payPanel()}</div>`);
    const bv = $('#tmBv'), go = $('#tmGo'), chips = document.querySelectorAll('#tmBoard .chip');
    const valid = () => bet >= cfg.min && bet <= max && bet % 1000 === 0;
    const set = v => { bet = v; if (valid()) $('#tmErr').innerHTML = ''; chips.forEach(c => c.setAttribute('aria-pressed', +c.dataset.b === v)) };
    chips.forEach(c => c.onclick = () => { bv.value = won(+c.dataset.b); set(+c.dataset.b); kp.classList.add('hide') });
    bv.oninput = () => { const d = digits(bv.value); bv.value = d ? won(d) : ''; set(d) };
    const kp = F.numpad(bv, { money: true, maxLen: 9, compact: true }); kp.classList.add('hide');
    bv.addEventListener('focus', () => kp.classList.remove('hide'));
    bv.addEventListener('click', () => kp.classList.remove('hide'));
    $('#tmBack').onclick = pickScreen;
    go.onclick = async () => {
      if (!valid()) { msg($('#tmErr'), 'err', bet ? `${won(cfg.min)}원부터 ${won(max)}원 사이로, 1,000원 단위로 적어 주세요.` : '먼저 칩을 고르거나 금액을 적어 주세요.'); return; }
      go.disabled = true; msg($('#tmErr'), 'wait', '지갑에서 돈을 빼는 중…');
      const r = await api('bet', { id: W.id, booth: BOOTH, amount: bet });
      if (!r.ok) { msg($('#tmErr'), 'err', r.msg); go.disabled = false; return; }
      W.balance = r.balance; G.amount = bet; G.playId = r.playId;
      store.set('tm_active', { id: W.id, nickname: W.nickname, playId: r.playId, total: bet, y: G.y, started: false, stopCs: null });
      timerScreen();
    };
  }

  /* ---------- 4. 스톱워치 ----------
     숫자 전체가 고르게 옅어지다가 목표 cfg.blind초 전(T초)에 사라져요. 처음 30%(최대 2초)는 또렷하게.
     사라지는 때를 목표에 맞춰서, 어느 사건을 골라도 머릿속으로 세는 시간은 같아요. 0이면 끝까지 보여 줌. */
  const fadeOf = (t, T) => { if (!(T > 0)) return 1; const a = Math.min(2, .3 * T); return 1 - Math.max(0, Math.min(1, (t - a) / (T - a))); };
  function timerScreen() {
    const ev = EVENTS.find(x => x.y === G.y), target = tcs(ev.y), T = cfg.blind > 0 ? Math.max(1, target / 100 - cfg.blind) : 0;
    render(`<div class="toprow">${F.flow(STEPS, 3)}<span class="meta">${esc(W.nickname)} · ${won(G.amount)}원 걸었어요${F.playsTag(BOOTH, W.left)}</span></div>
      <div class="tmwrap">
        <p class="tmgoal"><span>${ev.y} ${esc(ev.name)}</span> 목표 <b>${fmt(target)}초</b></p>
        <div class="tmclock" aria-live="off">
          <div class="tmrow"><span class="tmd" id="tmNum">00.00</span><small>초</small></div>
          <p class="tmcue" id="tmCue">${T > 0 ? '시작하면 숫자가 점점 옅어져요' : '숫자는 끝까지 보여요'}</p>
        </div>
        <button class="btn primary tmbtn" id="tmBtn">시작</button>
        <p class="note" id="tmNote">${T > 0 ? `숫자는 점점 옅어지다가 목표 ${cfg.blind}초 전(${T.toFixed(2)}초)에 사라져요. 그다음은 머릿속으로 세어 멈추세요.` : '목표 시간에 맞춰 멈춤을 누르세요.'}</p>
      </div>`);
    const btn = $('#tmBtn'), num = $('#tmNum'), cue = $('#tmCue');
    let t0 = 0, state = 'ready', phase = '';
    const show = (cs, op) => { num.textContent = fmt(Math.min(cs, 9999)); num.style.opacity = op == null || op >= 1 ? '' : op.toFixed(3); };
    const setCue = (k, text) => { if (phase === k) return; phase = k; cue.textContent = text; cue.classList.toggle('go', k === 'gone'); };
    const now = e => (e && e.timeStamp && e.timeStamp < 1e11) ? e.timeStamp : performance.now();
    const tick = () => {
      const ms = performance.now() - t0, cs = Math.floor(ms / 10), t = ms / 1000;
      show(cs, fadeOf(t, T));
      if (T > 0) setCue(t >= T ? 'gone' : 'fade', t >= T ? '이제 머릿속으로 세어요' : '숫자가 점점 옅어져요');
      if (cs >= LIMIT_S * 100) { stop(null); return; }
      raf = requestAnimationFrame(tick);
    };
    const stop = e => {
      if (state !== 'run') return;
      const ms = e ? now(e) - t0 : null;
      if (ms != null && ms < 1000) return; // 시작 직후 실수로 두 번 누른 것은 무시
      state = 'done'; cancelAnimationFrame(raf);
      const cs = ms == null ? null : Math.floor(ms / 10);
      G.stopCs = cs;
      const act = store.get('tm_active', {}); act.stopCs = cs; store.set('tm_active', act);
      if (cs == null) { num.textContent = '--.--'; num.style.opacity = ''; setCue('end', '시간 초과'); }
      else { show(cs, null); setCue('end', '여기서 멈췄어요'); }
      btn.disabled = true; btn.textContent = cs == null ? '시간 초과' : '멈췄어요';
      $('#tmNote').textContent = '잠시 뒤 결과를 보여 드려요.';
      setTimeout(resolve, 1100);
    };
    btn.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (state === 'ready') {
        state = 'run'; t0 = now(e);
        const act = store.get('tm_active', {}); act.started = true; store.set('tm_active', act);
        btn.textContent = '멈춤'; btn.classList.add('stop');
        if (T <= 0) setCue('run', '목표 시간에 맞춰 멈추세요');
        raf = requestAnimationFrame(tick);
      } else stop(e);
    });
    btn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); btn.dispatchEvent(new PointerEvent('pointerdown')); } });
    btn.focus();
  }

  /* ---------- 5. 결과 ---------- */
  async function resolve() {
    const ev = EVENTS.find(x => x.y === G.y), target = tcs(ev.y), cs = G.stopCs;
    const errCs = cs == null ? null : Math.abs(cs - target), err = errCs == null ? null : errCs / 100;
    const mult = err == null ? 0 : multOf(err), pay = Math.round(G.amount * mult / 100) * 100, net = pay - G.amount;
    const band = err == null ? -1 : (parseBands(cfg.bands).find(b => err <= b.e + 1e-9) || { e: -1 }).e;
    const early = cs != null && cs < target;
    const memo = `경제사 타이머 · ${ev.y} ${ev.name} · ${cs == null ? '시간 초과' : fmt(cs) + '초'}`;
    const log = store.get('tm_log', []); log.unshift({ id: W.id, n: W.nickname, bet: G.amount, pay, err, o: `${ev.y} ${ev.name} · ${cs == null ? '시간 초과' : `${fmt(cs)}초 (오차 ${err.toFixed(2)})`}`, t: Date.now() }); store.set('tm_log', log.slice(0, 300)); drawLog();
    const pages = [
      { h: `${ev.y} ${ev.name}`, html: ev.story.map(p => `<p>${esc(p)}</p>`).join('') },
      cfg.blind > 0
        ? { h: '머릿속 시계는 얼마나 정확할까요?', html: `<p>숫자가 사라진 뒤 목표까지 ${cfg.blind}초는 머릿속으로 세야 해요. 어느 사건을 골라도 이 시간은 같아요. 사람의 시간 감각은 세는 시간이 길수록 더 크게 흔들려서, 10초를 세면 1초 안팎으로 어긋나는 일이 흔해요.</p><p>${err == null ? '이번에는 시간이 지나도 멈추지 않았어요.' : `이번에는 ${err.toFixed(2)}초 ${errCs === 0 ? '어긋났어요. 아주 드문 결과예요.' : early ? '일찍 멈췄어요. 긴장하면 시간이 빨리 가는 것처럼 느껴 일찍 누르는 사람이 많아요.' : '늦게 멈췄어요. 숫자가 옅어지는 동안 박자를 놓치면 그만큼 늦어지기 쉬워요.'}`}</p>` }
        : { h: '왜 0.01초를 맞히기 어려울까요?', html: '<p>사람은 눈으로 보고 손가락을 움직이기까지 보통 0.2초쯤 걸려요(반응 시간). 그래서 숫자를 보고 누르면 늦고, 미리 예측해서 눌러야 해요.</p><p>게다가 패드 화면은 1초에 60번 바뀌어서, 0.01초 단위 숫자 중 일부는 화면에 나타나지도 않아요.</p>' },
      { h: '시장 타이밍', html: '<p>주식을 가장 쌀 때 사서 가장 비쌀 때 파는 걸 시장 타이밍이라고 해요. 정해진 목표가 있는 스톱워치도 이렇게 어려운데, 목표가 언제인지조차 모르는 시장에서는 훨씬 더 어려워요.</p><p>그래서 많은 투자자는 타이밍을 노리기보다 매달 조금씩 나눠 사는 방법(적립식 투자)을 써요.</p>' }];
    render(`<div class="toprow">${F.flow(STEPS, 4)}<span class="meta">${esc(W.nickname)} · ${esc(W.id)}번${F.playsTag(BOOTH, W.left)}</span></div>
    <div class="rgrid even">
      <div class="rmain">
        <p class="tmev">${ev.y} ${esc(ev.name)} <span>${esc(ev.tag)}</span></p>
        <div class="tmcmp"><div><small>목표</small><b>${fmt(target)}</b></div><div><small>멈춘 시간</small><b class="${cs == null ? 'badc' : ''}">${cs == null ? '초과' : fmt(cs)}</b></div><div><small>오차${err == null ? '' : ` · <em>${errCs === 0 ? '정확해요' : early ? '빨랐어요' : '늦었어요'}</em>`}</small><b>${err == null ? '-' : err.toFixed(2) + '초'}</b></div></div>
        <div class="result"><p class="lab">${esc(W.nickname)} 님이 돌려받는 돈</p><div class="amt">${won(pay)}원</div></div>
        ${F.strip([['건 돈', won(G.amount) + '원'], ['배율', mult + '배'], ['손익', sign(net) + '원', net >= 0 ? 'okc' : 'badc']])}
        <p class="paystate" id="tmPay"><span class="spinner"></span>지갑에 넣는 중</p>
      </div>
      ${F.explainer(pages, '경제사 이야기')}
    </div>
    ${F.againBtns('tm')}`);
    const req = { id: W.id, playId: G.playId, amount: pay, memo };
    const r = await api('payout', req);
    store.del('tm_active');
    if (r.ok) $('#tmPay').textContent = `지갑에 넣었어요 · 잔액 ${won(r.balance)}원 · ${Math.max(0, W.left - 1)}번 남음`;
    else { const un = store.get('tm_unsent', []); un.push(req); store.set('tm_unsent', un); $('#tmPay').textContent = `아직 못 넣었어요 (${r.msg}). 위쪽 안내에서 다시 보낼 수 있어요.`; paintBanner(); }
    F.setAgain('tm', { ok: r.ok, left: W.left - 1, balance: r.balance, min: cfg.min, onRetry: () => { const id = W.id; intro(); lookup(id); }, onNext: () => intro() });
  }

  /* ---------- 부스 기록 (평균 오차도 보여 줘서 배율표를 조정할 때 참고) ---------- */
  function drawLog() {
    if (!$('#tmSum')) return;
    const log = store.get('tm_log', []);
    const tb = log.reduce((s, x) => s + x.bet, 0), tp = log.reduce((s, x) => s + x.pay, 0), bal = tb - tp;
    const errs = log.filter(x => x.err != null).map(x => x.err);
    const avg = errs.length ? (errs.reduce((s, x) => s + x, 0) / errs.length).toFixed(2) + '초' : '-';
    $('#tmSum').innerHTML = `<div><small>진행한 판</small><b>${log.length}판</b></div><div><small>부스 손익</small><b class="${bal >= 0 ? 'okc' : 'badc'}">${sign(bal)}</b></div>
    <div><small>평균 오차</small><b>${avg}</b></div><div><small>돌려준 돈</small><b>${won(tp)}</b></div>`;
    $('#tmLog').innerHTML = log.length ? log.slice(0, 30).map(x => { const d = x.pay - x.bet; return `<li><span class="n">${esc(x.id)}번 ${esc(x.n)}</span><span class="s ${d >= 0 ? 'okc' : 'badc'}">${sign(d)}</span><small><span>${F.fmtTime(x.t)} · ${esc(x.o)}</span></small></li>` }).join('')
      : '<li class="muted" style="display:block">아직 진행한 판이 없어요.</li>';
  }

  F.views.timer = {
    init() {},
    show() { paintBanner(); drawLog(); if (!G) intro(); },
    settings: {
      fill(def) { const a = def ? DEF : cfg; $('#sTmMin').value = won(a.min); $('#sTmMax').value = won(a.max); $('#sTmBlind').value = a.blind; $('#sTmBands').value = a.bands; },
      save() {
        const mn = digits($('#sTmMin').value), mx = digits($('#sTmMax').value), blind = Math.max(0, Math.min(12, parseFloat($('#sTmBlind').value) || 0));
        const bands = $('#sTmBands').value.trim();
        if (!mn || mx < mn) return '최대 베팅이 최소 베팅보다 커야 해요.';
        if (!parseBands(bands).length) return '배율표를 한 줄에 하나씩 "오차(초), 배율" 모양으로 적어 주세요. 예: 0.05, 2';
        cfg = { min: mn, max: mx, blind, bands }; store.set('tm_cfg', cfg); if (!G) intro();
        return '저장했어요. 다음 참가자부터 적용돼요.';
      }
    },
    _test: { EVENTS, multOf, fmt }
  };
})();
