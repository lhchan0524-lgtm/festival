/* 간이 모의투자: 가상 뉴스를 보고 가상 투자금 100만 원을 상품에 나눠 담기 (지갑 돈과 무관, 카드당 1회)
   + 결과 발표 화면(#reveal): 공개 전에는 참여 인원과 인기 상품, 공개 후에는 상품별 수익률과 순위 */
(() => {
  const { $, esc, won, store, api, rawApi, msg } = F;
  const S = window.INVEST;
  const PK = S.products.map(p => p.key), PN = Object.fromEntries(S.products.map(p => [p.key, p.name]));
  let card = null, alloc = null, who = null, predict = null;
  const STEPS = ['카드 확인', '나눠 담기', '수익률 예측', '완료'];
  const pctTxt = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + '%';
  const newsHtml = () => `<div class="news">${S.news.map((n, i) => `<article><small>가상 뉴스 ${i + 1}</small><h3>${esc(n.h)}</h3><p>${esc(n.b)}</p></article>`).join('')}</div>`;

  function intro(note) {
    alloc = null; who = null;
    $('#ivBoard').innerHTML = `${F.flow(STEPS, 0)}<div class="kicker">게임 4 · 마무리 이벤트 · 지갑 돈은 쓰지 않아요</div>
      <h2 class="big">${esc(S.title)}</h2>
      ${F.howto([
        ['뉴스 읽기', '아래 가상 뉴스를 읽고 어떤 상품이 오를지 생각해요.'],
        [`${won(S.budget / 10000)}만 원 나눠 담기`, `가상 투자금을 상품에 나눠 담아요. 한 상품엔 최대 ${won(S.maxShare / 10000)}만 원!`],
        ['수익률 예측', '가장 많이 오를 상품이 몇 % 오를지 예측해요.'],
        ['결과는 축제 끝에', '수익률 1등에게 특별 상품이 있어요.']])}
      ${newsHtml()}
      <div style="height:16px"></div>
      ${F.todo('뉴스를 다 읽었으면 운영진에게 <em>참가 카드</em>를 보여 주세요.')}
      <div class="cardin" data-card="invest"></div>
      <div id="ivMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>`;
    card = F.cardInput('invest', lookup);
    card.focus();
  }
  async function lookup(id) {
    msg($('#ivMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('investGet', { id });
    if (!r.ok) { msg($('#ivMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    if (r.revealed) { msg($('#ivMsg'), 'err', '결과가 이미 공개돼서 더 이상 투자할 수 없어요.'); card.clear(); return; }
    if (r.vote) { msg($('#ivMsg'), 'err', `${id}번 ${r.nickname} 님은 이미 투자했어요: ${summary(r.vote.alloc)}`); card.clear(); return; }
    predict = null;
    who = { id, nickname: r.nickname }; alloc = Object.fromEntries(PK.map(k => [k, 0])); allocScreen();
  }
  const summary = a => PK.filter(k => a[k]).map(k => `${PN[k]} ${won(a[k])}원`).join(', ') || '-';
  const used = () => PK.reduce((s, k) => s + alloc[k], 0);

  /* 배분 화면: 상품마다 슬라이더(10만 원 단위, 최대 70만 원) + '남은 돈 전부' 버튼. 다시 그리지 않고 값만 바꿔서 끌기가 끊기지 않게 */
  function allocScreen() {
    const N = S.maxShare / S.step, CAP = S.maxShare;
    $('#ivBoard').innerHTML = `${F.flow(STEPS, 1)}<div class="kicker">모의투자 · ${esc(who.nickname)} · ${esc(who.id)}번</div>
      <h2 class="big">${esc(S.title)}</h2>
      ${F.todo(`막대를 끌어 <em>${won(S.budget / 10000)}만 원</em>을 나눠 담으세요. 남은 투자금이 <em>0원</em>이 되면 다음으로!`)}
      <details class="newsfold"><summary>뉴스 다시 보기</summary>${newsHtml()}</details>
      <div class="quick"><span class="muted">한 상품에 최대 ${won(CAP)}원 · 분산투자 규칙</span><button class="chip" data-clear>모두 비우기</button></div>
      <div class="alloc">${S.products.map(p => `<div class="arow" data-row="${p.key}">
          <div class="ahead"><b>${esc(p.name)}</b> <span class="risk">${esc(p.risk)}</span><span class="aval" data-val="${p.key}">0원</span></div>
          <span class="muted">${esc(p.desc)}</span>
          <div class="aslide"><div class="atrack"><input type="range" min="0" max="${N}" step="1" value="0" data-r="${p.key}" aria-label="${esc(p.name)} 투자 금액">
          <div class="ticks" aria-hidden="true"><span>0</span><span>${won(CAP / 2 / 10000)}만</span><span>${won(CAP / 10000)}만 (최대)</span></div></div>
          <button class="btn ghost sm" data-rest="${p.key}">남은 돈 넣기</button></div>
        </div>`).join('')}</div>
      <div class="wal"><span>남은 투자금</span><span class="bal" id="ivLeft"></span></div>
      <div id="ivErr"></div>
      <div class="btns"><button class="btn red" id="ivGo" disabled>다음: 수익률 예측</button><button class="btn ghost" id="ivCancel">취소</button></div>
      <p class="muted">막대를 끌어서 정하거나, '남은 돈 넣기'를 누르세요(최대 ${won(CAP)}원까지). ${won(S.step)}원 단위예요.</p>`;
    const sync = () => {
      const left = S.budget - used();
      PK.forEach(k => {
        const r = document.querySelector(`[data-r="${k}"]`);
        r.value = alloc[k] / S.step;
        r.style.setProperty('--p', (alloc[k] / CAP * 100) + '%'); // 막대 끝 = 최대 70만 원
        document.querySelector(`[data-val="${k}"]`).textContent = won(alloc[k]) + '원';
        document.querySelector(`[data-rest="${k}"]`).disabled = left <= 0 || alloc[k] >= CAP;
        document.querySelector(`[data-row="${k}"]`).classList.toggle('on', alloc[k] > 0);
      });
      const el = $('#ivLeft'); el.textContent = won(left) + '원'; el.classList.toggle('okc', left === 0);
      $('#ivGo').disabled = left !== 0;
    };
    document.querySelectorAll('[data-r]').forEach(r => r.addEventListener('input', () => {
      const k = r.dataset.r, others = used() - alloc[k];
      alloc[k] = Math.min(+r.value * S.step, S.budget - others, CAP); // 남은 돈보다 많이 끌면 남은 만큼만
      sync();
    }));
    document.querySelectorAll('[data-rest]').forEach(b => b.onclick = () => { const k = b.dataset.rest; alloc[k] = Math.min(CAP, alloc[k] + S.budget - used()); sync(); });
    document.querySelector('[data-clear]').onclick = () => { PK.forEach(k => alloc[k] = 0); sync(); };
    $('#ivCancel').onclick = () => intro();
    $('#ivGo').onclick = predictScreen;
    sync();
  }

  /* 예측 화면: 동점일 때 순위를 가르는 질문 (키패드로 % 입력) */
  function predictScreen() {
    $('#ivBoard').innerHTML = `${F.flow(STEPS, 2)}<div class="kicker">모의투자 · ${esc(who.nickname)} · ${esc(who.id)}번 · 마지막 질문</div>
      <h2 class="big">${esc(S.predict)}</h2>
      ${F.todo('키패드로 숫자를 넣고 <em>이대로 투자하기</em>를 누르세요.')}
      <p class="lead">수익률이 같은 사람이 여럿이면, 실제로 가장 많이 오른 상품의 수익률에 <b>더 가깝게 예측한 사람</b>이 위로 가요.</p>
      <div class="wal"><span>내 투자</span><span class="muted" style="text-align:right">${esc(summary(alloc))}</span></div>
      <div class="money"><input id="ivPred" inputmode="none" autocomplete="off" placeholder="0" aria-label="예측 수익률"><span>%</span></div>
      <div id="ivErr"></div>
      <div class="btns kbonly"><button class="btn red" id="ivGo2" disabled>이대로 투자하기</button></div>
      <div class="btns"><button class="btn ghost" id="ivBack">배분 다시 하기</button></div>
      <p class="muted">투자하면 바꿀 수 없어요.</p>`;
    const inp = $('#ivPred');
    if (predict != null) inp.value = predict;
    const ok = () => { const v = inp.value.replace(/[^0-9]/g, ''); return v !== '' && +v <= 1000 ? +v : null; };
    inp.addEventListener('input', () => { inp.value = inp.value.replace(/[^0-9]/g, '').slice(0, 4); $('#ivGo2').disabled = ok() == null; });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    F.numpad(inp, { maxLen: 4, onEnter: () => submit(), enterLabel: '이대로 투자하기' });
    $('#ivGo2').onclick = submit;
    $('#ivBack').onclick = () => { predict = ok(); allocScreen(); };
    async function submit() {
      const v = ok();
      if (v == null) { msg($('#ivErr'), 'err', '0 ~ 1000 사이의 숫자로 입력해 주세요.'); return; }
      predict = v; msg($('#ivErr'), 'wait', '투자 기록을 저장하는 중…');
      const r = await api('invest', { id: who.id, alloc, predict: v });
      if (!r.ok) { msg($('#ivErr'), 'err', r.msg); return; }
      const log = store.get('iv_log', []); log.unshift({ id: who.id, n: who.nickname, a: Object.assign({}, alloc), p: v, t: Date.now() }); store.set('iv_log', log.slice(0, 500));
      intro(`${who.nickname} 님 투자 완료! ${summary(alloc)} · 예측 +${v}%. 결과는 축제가 끝날 때 발표돼요.`);
      side();
    }
  }

  async function side() {
    const r = await rawApi('investBoard', {});
    $('#ivSum').innerHTML = r.ok ? `<div><small>참여 인원</small><b>${r.count}명</b></div><div><small>결과</small><b>${r.revealed ? '공개됨' : '발표 전'}</b></div>` : `<div style="grid-column:1/-1"><small>${esc(r.msg)}</small></div>`;
    const log = store.get('iv_log', []);
    $('#ivLog').innerHTML = log.length ? log.slice(0, 30).map(x => `<li><span class="n">${esc(x.id)}번 ${esc(x.n)}</span><span class="s">${F.fmtTime(x.t)}</span><small><span>${esc(summary(x.a))}${x.p != null ? ` · 예측 +${x.p}%` : ''}</span></small></li>`).join('') : '<li class="muted" style="display:block">아직 투자한 사람이 없어요.</li>';
  }

  /* ---------- 결과 발표 화면 ---------- */
  let rvTimer = 0;
  async function drawReveal() {
    const r = await rawApi('investBoard', { limit: 300 });
    $('#rvConn').textContent = r.ok ? `마지막 갱신 ${new Date().toLocaleTimeString('ko-KR')}` : '서버 연결을 다시 시도하는 중…';
    if (!r.ok) return;
    const total = PK.reduce((s, k) => s + (r.popular[k] || 0), 0) || 1;
    $('#rvSub').textContent = `${S.title} · 가상 투자금 ${won(S.budget)}원 · 참여 ${r.count}명`;
    if (!r.revealed) {
      $('#rvTitle').textContent = '모의투자 결과 발표';
      $('#rvMain').innerHTML = `<h2 class="rvh">학생들이 가장 많이 투자한 상품</h2><div class="rvbars">${S.products.map(p => { const v = (r.popular[p.key] || 0) / total * 100; return `<div class="rvb"><span>${esc(p.name)}</span><div><i style="width:${v}%"></i></div><b>${v.toFixed(0)}%</b></div>` }).join('')}</div>
        <p class="rvwait">결과는 곧 공개됩니다!</p>`;
      $('#rvPod').innerHTML = ''; $('#rvList').innerHTML = ''; $('#rvNote').textContent = '수익률이 같으면 가장 많이 오른 상품의 수익률에 더 가깝게 예측한 사람이 위'; return;
    }
    $('#rvTitle').textContent = '모의투자 결과';
    const R = r.returns || {}, maxAbs = Math.max(1, ...PK.map(k => Math.abs(+R[k] || 0)));
    $('#rvMain').innerHTML = `<h2 class="rvh">상품별 수익률</h2><div class="rvbars ret">${S.products.slice().sort((a, b) => (+R[b.key] || 0) - (+R[a.key] || 0)).map(p => { const v = +R[p.key] || 0; return `<div class="rvb ${v >= 0 ? 'up' : 'down'}"><span>${esc(p.name)}</span><div><i style="width:${Math.abs(v) / maxAbs * 100}%"></i></div><b>${pctTxt(v)}</b></div>` }).join('')}</div>`;
    const list = r.list || [];
    $('#rvPod').innerHTML = [1, 0, 2].map(i => { const x = list[i]; return `<div class="pod p${i + 1} ${x ? '' : 'empty'}"><div class="who">${x ? esc(x.nickname) : '-'}</div>
      <div class="amt">${x ? pctTxt(x.ret) : '&nbsp;'}</div><div class="pct">${x ? won(x.value) + '원' + (x.predict != null ? ` · 예측 +${x.predict}%` : '') : '&nbsp;'}</div><div class="block">${i + 1}</div></div>` }).join('');
    $('#rvList').innerHTML = list.slice(3).map((x, k) => `<li><b>${k + 4}</b><span class="n">${esc(x.nickname)}${x.predict != null ? ` <small class="pred">예측 +${x.predict}%</small>` : ''}</span><span class="s">${pctTxt(x.ret)}</span><span class="p">${won(x.value)}원</span></li>`).join('');
    $('#rvNote').textContent = `수익률이 같으면 최고 수익률(${pctTxt(r.best || 0)})에 더 가깝게 예측한 사람이 위`;
  }

  F.views.invest = { init() {}, show() { intro(); side(); } };
  F.views.reveal = {
    init() { $('#rvFull').onclick = async () => { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen() } catch (e) { } }; },
    show() { drawReveal(); clearInterval(rvTimer); rvTimer = setInterval(() => { if (F.current === 'reveal') drawReveal(); else clearInterval(rvTimer); }, 10000); }
  };
  F.investProducts = S.products;
})();
