/* 간이 모의투자: 가상 뉴스를 보고 가상 투자금 100만 원을 상품에 나눠 담기 (지갑 돈과 무관, 카드당 1회)
   + 결과 발표 화면(#reveal): 공개 전에는 참여 인원과 인기 상품, 공개 후에는 상품별 수익률과 순위 */
(() => {
  const { $, esc, won, store, api, rawApi, msg } = F;
  const S = window.INVEST;
  const PK = S.products.map(p => p.key), PN = Object.fromEntries(S.products.map(p => [p.key, p.name]));
  let card = null, alloc = null, who = null, predict = null;
  const STEPS = ['카드 확인', '나눠 담기', '수익률 예측', '완료'];
  const pctTxt = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + '%';
  const newsHtml = () => `<div class="news">${S.news.map((n, i) => `<article><small>뉴스 ${i + 1}</small><h3>${esc(n.h)}</h3><p>${esc(n.b)}</p></article>`).join('')}</div>`;

  function intro(note) {
    alloc = null; who = null;
    $('#ivBoard').innerHTML = `${F.flow(STEPS, 0)}
      <h2 class="title">${esc(S.title)}</h2>
      <p class="sub">지갑 돈은 쓰지 않는 마무리 이벤트예요. 가상 투자금 ${won(S.budget / 10000)}만 원을 나눠 담고, 축제가 끝나면 수익률이 가장 높은 사람에게 상품을 드려요.</p>
      ${F.howto([
        '아래 가상 뉴스를 읽고 어떤 상품이 오를지 생각해요.',
        `${won(S.budget / 10000)}만 원을 상품에 나눠 담아요. 한 상품에는 ${won(S.maxShare / 10000)}만 원까지 담을 수 있어요.`,
        '가장 많이 오를 상품이 몇 % 오를지 적어요. 수익률이 같을 때 순위를 정하는 데 써요.'])}
      ${newsHtml()}
      ${F.todo('뉴스를 다 읽었으면 운영진이 참가 카드의 QR을 찍어요.')}
      <div class="cardin" data-card="invest"></div>
      <div id="ivMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>`;
    card = F.cardInput('invest', lookup);
    card.focus();
  }
  async function lookup(id, skip) { // skip: '다시 시도'로 같은 참가자가 이어 할 때는 확인 화면 생략
    msg($('#ivMsg'), 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('investGet', { id });
    if (!r.ok) { msg($('#ivMsg'), 'err', r.msg); card.clear(); card.focus(); return; }
    if (r.revealed) { msg($('#ivMsg'), 'err', '결과가 이미 공개돼서 이제는 투자할 수 없어요.'); card.clear(); return; }
    if (r.vote) { msg($('#ivMsg'), 'err', `${id}번 ${r.nickname} 님은 이미 투자했어요: ${summary(r.vote.alloc)}`); card.clear(); return; }
    predict = null;
    who = { id, nickname: r.nickname }; alloc = Object.fromEntries(PK.map(k => [k, 0]));
    F.confirmWho('#ivBoard', { flow: F.flow(STEPS, 0, '참가자 확인'), w: who, booth: 'invest', left: 1, onOk: allocScreen, onNo: () => intro() });
  }
  const summary = a => PK.filter(k => a[k]).map(k => `${PN[k]} ${won(a[k])}원`).join(', ') || '-';
  const used = () => PK.reduce((s, k) => s + alloc[k], 0);

  /* 배분 화면: 상품마다 슬라이더(10만 원 단위, 최대 70만 원) + '남은 돈 전부' 버튼. 다시 그리지 않고 값만 바꿔서 끌기가 끊기지 않게 */
  /* 나눠 담기: 상품마다 금액 칸(0, 10만 … 70만)을 한 번 눌러 정함. 손가락으로 칸을 따라 밀어도 돼요.
     (패드에서 막대 손잡이를 정확히 잡아 끌기가 어려워서 칸 누르기로 바꿈) */
  function allocScreen() {
    const N = S.maxShare / S.step, CAP = S.maxShare, unit = v => v ? `${won(v * S.step / 10000)}만` : '0';
    $('#ivBoard').innerHTML = `${F.flow(STEPS, 1)}
      <h2 class="title">${won(S.budget / 10000)}만 원을 나눠 담아 주세요</h2>
      <p class="sub">${esc(who.nickname)} 님(${esc(who.id)}번) · 담을 금액 칸을 누르세요. 한 상품에는 ${won(CAP / 10000)}만 원까지 담을 수 있어요.</p>
      <details class="newsfold"><summary>뉴스 다시 보기</summary>${newsHtml()}</details>
      <div class="alloc">${S.products.map(p => `<div class="arow" data-row="${p.key}">
          <div class="ahead"><b>${esc(p.name)}</b><span class="risk">${esc(p.risk)}</span><span class="aval" data-val="${p.key}">0원</span></div>
          <p class="adesc">${esc(p.desc)}</p>
          <div class="blocks" data-r="${p.key}" role="group" aria-label="${esc(p.name)}에 담을 금액">${Array.from({ length: N + 1 }, (_, v) =>
            `<button type="button" class="blk${v ? '' : ' zero'}" data-v="${v}" aria-label="${esc(p.name)} ${v ? won(v * S.step) + '원' : '0원'}">${unit(v)}</button>`).join('')}</div>
        </div>`).join('')}</div>
      <div class="leftrow"><span>남은 투자금</span><b id="ivLeft"></b><button class="btn ghost sm" data-clear>모두 비우기</button></div>
      <div id="ivErr"></div>
      <div class="btns"><button class="btn primary" id="ivGo">다음</button><button class="btn ghost" id="ivCancel">취소</button></div>`;
    const setTo = (k, v) => { const max = Math.min(CAP, S.budget - (used() - alloc[k])); const a = v * S.step; if (a > max || a === alloc[k]) return; alloc[k] = a; sync(); };
    const sync = () => {
      const left = S.budget - used();
      PK.forEach(k => {
        const max = Math.min(CAP, alloc[k] + left), cur = alloc[k] / S.step;
        document.querySelectorAll(`[data-r="${k}"] .blk`).forEach(b => {
          const v = +b.dataset.v;
          b.classList.toggle('fill', v > 0 && v <= cur);
          b.classList.toggle('cur', v === cur);
          b.setAttribute('aria-pressed', v === cur);
          b.disabled = v * S.step > max;
        });
        document.querySelector(`[data-val="${k}"]`).textContent = won(alloc[k]) + '원';
        document.querySelector(`[data-row="${k}"]`).classList.toggle('on', alloc[k] > 0);
      });
      const el = $('#ivLeft'); el.textContent = won(left) + '원'; el.classList.toggle('okc', left === 0);
      if (left === 0) $('#ivErr').innerHTML = '';
    };
    document.querySelectorAll('.blocks').forEach(g => {
      const k = g.dataset.r;
      const pick = e => { const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('.blk'); if (b && g.contains(b) && !b.disabled) setTo(k, +b.dataset.v); };
      /* 누른 칸에서 손을 떼면 그 금액으로. 가로로 밀면 지나가는 칸으로 바뀜.
         세로로 움직이면 화면 스크롤로 넘어가서(pointercancel) 금액이 바뀌지 않음.
         click 에만 기대지 않음: 패드에서 터치 직후 click 이 빠지는 경우가 있어서 */
      let down = null;
      g.addEventListener('pointerdown', e => { down = { x: e.clientX, drag: false }; });
      g.addEventListener('pointermove', e => { if (!down) return; if (!down.drag && Math.abs(e.clientX - down.x) > 6) down.drag = true; if (down.drag) pick(e); });
      g.addEventListener('pointerup', e => { if (down) pick(e); down = null; });
      g.addEventListener('pointercancel', () => { down = null; });
      g.addEventListener('click', e => { const b = e.target.closest('.blk'); if (b && !b.disabled) setTo(k, +b.dataset.v); }); // 키보드(Enter·Space)
    });
    document.querySelector('[data-clear]').onclick = () => { PK.forEach(k => alloc[k] = 0); sync(); };
    $('#ivCancel').onclick = () => intro();
    $('#ivGo').onclick = () => { const left = S.budget - used(); if (left !== 0) { msg($('#ivErr'), 'err', `남은 투자금 ${won(left)}원을 마저 담아 주세요.`); return; } predictScreen(); };
    sync();
  }

  /* 예측 화면: 동점일 때 순위를 가르는 질문 (키패드로 % 입력) */
  function predictScreen() {
    $('#ivBoard').innerHTML = `${F.flow(STEPS, 2)}
      <div class="predgrid">
        <div>
          <h2 class="title">${esc(S.predict)}</h2>
          <p class="sub">수익률이 같은 사람이 여럿이면, 실제로 가장 많이 오른 상품의 수익률에 더 가깝게 적은 사람이 순위가 높아요.</p>
          <p class="predhd">${esc(who.nickname)} 님(${esc(who.id)}번)의 투자</p>
          <dl class="rows">${PK.filter(k => alloc[k]).map(k => `<div><dt>${esc(PN[k])}</dt><dd>${won(alloc[k])}원</dd></div>`).join('')}</dl>
          <p class="note">투자하고 나면 바꿀 수 없어요.</p>
          <div class="btns"><button class="btn ghost" id="ivBack">다시 나눠 담기</button></div>
        </div>
        <div class="predin">
          <div class="money"><input id="ivPred" inputmode="none" autocomplete="off" placeholder="0" aria-label="예측 수익률"><span>%</span></div>
          <div id="ivErr"></div>
          <div class="btns kbonly"><button class="btn primary" id="ivGo2" disabled>이대로 투자하기</button></div>
        </div>
      </div>`;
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
      if (v == null) { msg($('#ivErr'), 'err', '0부터 1000 사이의 숫자로 적어 주세요.'); return; }
      predict = v; msg($('#ivErr'), 'wait', '투자 기록을 저장하는 중…');
      const r = await api('invest', { id: who.id, alloc, predict: v });
      if (!r.ok) { msg($('#ivErr'), 'err', r.msg); return; }
      const log = store.get('iv_log', []); log.unshift({ id: who.id, n: who.nickname, a: Object.assign({}, alloc), p: v, t: Date.now() }); store.set('iv_log', log.slice(0, 500));
      intro(`${who.nickname} 님의 투자를 받았어요. ${summary(alloc)} · 예측 +${v}%. 결과는 축제가 끝날 때 발표해요.`);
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
        <p class="rvwait">결과는 축제가 끝나면 공개해요</p>`;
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
  F.investPreset = () => { try { return S.preset ? JSON.parse(atob([...S.preset].reverse().join(''))) : {}; } catch (e) { return {}; } };
})();
