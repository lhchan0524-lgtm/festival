/* 간이 모의투자: 가상 뉴스를 보고 가상 투자금 100만 원을 상품에 나눠 담기 (지갑 돈과 무관, 카드당 1회)
   + 결과 발표 화면(#reveal): 공개 전에는 참여 인원과 인기 상품, 공개 후에는 상품별 수익률과 순위 */
(() => {
  const { $, esc, won, store, api, rawApi, msg } = F;
  const S = window.INVEST;
  const PK = S.products.map(p => p.key), PN = Object.fromEntries(S.products.map(p => [p.key, p.name]));
  let card = null, alloc = null, who = null;
  const pctTxt = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + '%';
  const newsHtml = () => `<div class="news">${S.news.map((n, i) => `<article><small>가상 뉴스 ${i + 1}</small><h3>${esc(n.h)}</h3><p>${esc(n.b)}</p></article>`).join('')}</div>`;

  function intro(note) {
    alloc = null; who = null;
    $('#ivBoard').innerHTML = `<div class="kicker">게임 4 · 마무리 이벤트 · 지갑 돈과 상관없어요</div>
      <h2 class="big">${esc(S.title)}</h2>
      <p class="lead">아래 뉴스를 읽고, <b>가상 투자금 ${won(S.budget)}원</b>을 상품에 나눠 담으세요. 한 곳에 다 넣어도 되고 나눠도 돼요. 결과는 <b>축제가 끝날 때</b> 공개하고, 수익률 1등에게는 특별 상품이 있어요.</p>
      ${newsHtml()}
      <div class="field" style="margin:16px 0 6px">참가 카드</div>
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
    who = { id, nickname: r.nickname }; alloc = Object.fromEntries(PK.map(k => [k, 0])); allocScreen();
  }
  const summary = a => PK.filter(k => a[k]).map(k => `${PN[k]} ${won(a[k])}원`).join(', ') || '-';
  const used = () => PK.reduce((s, k) => s + alloc[k], 0);

  /* 배분 화면: 상품마다 슬라이더(10만 원 단위) + '남은 돈 전부' 버튼. 다시 그리지 않고 값만 바꿔서 끌기가 끊기지 않게 */
  function allocScreen() {
    const N = S.budget / S.step;
    $('#ivBoard').innerHTML = `<div class="kicker">모의투자 · ${esc(who.nickname)} · ${esc(who.id)}번</div>
      <h2 class="big">${esc(S.title)}</h2>
      <details class="newsfold"><summary>뉴스 다시 보기</summary>${newsHtml()}</details>
      <div class="quick"><span class="muted">빠르게 고르기</span>${S.products.map(p => `<button class="chip" data-all="${p.key}">${esc(p.name)}에 전부</button>`).join('')}<button class="chip" data-clear>모두 비우기</button></div>
      <div class="alloc">${S.products.map(p => `<div class="arow" data-row="${p.key}">
          <div class="ahead"><b>${esc(p.name)}</b> <span class="risk">${esc(p.risk)}</span><span class="aval" data-val="${p.key}">0원</span></div>
          <span class="muted">${esc(p.desc)}</span>
          <div class="aslide"><input type="range" min="0" max="${N}" step="1" value="0" data-r="${p.key}" aria-label="${esc(p.name)} 투자 금액">
          <button class="btn ghost sm" data-rest="${p.key}">남은 돈 전부</button></div>
          <div class="ticks" aria-hidden="true"><span>0</span><span>50만</span><span>100만</span></div>
        </div>`).join('')}</div>
      <div class="wal"><span>남은 투자금</span><span class="bal" id="ivLeft"></span></div>
      <div id="ivErr"></div>
      <div class="btns"><button class="btn red" id="ivGo" disabled>이대로 투자하기</button><button class="btn ghost" id="ivCancel">취소</button></div>
      <p class="muted">막대를 끌어서 정하거나, '남은 돈 전부'를 누르세요. ${won(S.step)}원 단위예요. 투자하면 바꿀 수 없어요.</p>`;
    const sync = () => {
      const left = S.budget - used();
      PK.forEach(k => {
        const r = document.querySelector(`[data-r="${k}"]`);
        r.value = alloc[k] / S.step;
        r.style.setProperty('--p', (alloc[k] / S.budget * 100) + '%');
        document.querySelector(`[data-val="${k}"]`).textContent = won(alloc[k]) + '원';
        document.querySelector(`[data-rest="${k}"]`).disabled = left <= 0;
        document.querySelector(`[data-row="${k}"]`).classList.toggle('on', alloc[k] > 0);
      });
      const el = $('#ivLeft'); el.textContent = won(left) + '원'; el.classList.toggle('okc', left === 0);
      $('#ivGo').disabled = left !== 0;
    };
    document.querySelectorAll('[data-r]').forEach(r => r.addEventListener('input', () => {
      const k = r.dataset.r, others = used() - alloc[k];
      alloc[k] = Math.min(+r.value * S.step, S.budget - others); // 남은 돈보다 많이 끌면 남은 만큼만
      sync();
    }));
    document.querySelectorAll('[data-rest]').forEach(b => b.onclick = () => { const k = b.dataset.rest; alloc[k] += S.budget - used(); sync(); });
    document.querySelectorAll('[data-all]').forEach(b => b.onclick = () => { PK.forEach(k => alloc[k] = 0); alloc[b.dataset.all] = S.budget; sync(); });
    document.querySelector('[data-clear]').onclick = () => { PK.forEach(k => alloc[k] = 0); sync(); };
    $('#ivCancel').onclick = () => intro();
    $('#ivGo').onclick = async () => {
      $('#ivGo').disabled = true; msg($('#ivErr'), 'wait', '투자 기록을 저장하는 중…');
      const r = await api('invest', { id: who.id, alloc });
      if (!r.ok) { msg($('#ivErr'), 'err', r.msg); $('#ivGo').disabled = false; return; }
      const log = store.get('iv_log', []); log.unshift({ id: who.id, n: who.nickname, a: Object.assign({}, alloc), t: Date.now() }); store.set('iv_log', log.slice(0, 500));
      intro(`${who.nickname} 님 투자 완료! ${summary(alloc)}. 결과는 축제가 끝날 때 발표돼요.`);
      side();
    };
    sync();
  }

  async function side() {
    const r = await rawApi('investBoard', {});
    $('#ivSum').innerHTML = r.ok ? `<div><small>참여 인원</small><b>${r.count}명</b></div><div><small>결과</small><b>${r.revealed ? '공개됨' : '발표 전'}</b></div>` : `<div style="grid-column:1/-1"><small>${esc(r.msg)}</small></div>`;
    const log = store.get('iv_log', []);
    $('#ivLog').innerHTML = log.length ? log.slice(0, 30).map(x => `<li><span class="n">${esc(x.id)}번 ${esc(x.n)}</span><span class="s">${F.fmtTime(x.t)}</span><small><span>${esc(summary(x.a))}</span></small></li>`).join('') : '<li class="muted" style="display:block">아직 투자한 사람이 없어요.</li>';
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
      $('#rvPod').innerHTML = ''; $('#rvList').innerHTML = ''; return;
    }
    $('#rvTitle').textContent = '모의투자 결과';
    const R = r.returns || {}, maxAbs = Math.max(1, ...PK.map(k => Math.abs(+R[k] || 0)));
    $('#rvMain').innerHTML = `<h2 class="rvh">상품별 수익률</h2><div class="rvbars ret">${S.products.slice().sort((a, b) => (+R[b.key] || 0) - (+R[a.key] || 0)).map(p => { const v = +R[p.key] || 0; return `<div class="rvb ${v >= 0 ? 'up' : 'down'}"><span>${esc(p.name)}</span><div><i style="width:${Math.abs(v) / maxAbs * 100}%"></i></div><b>${pctTxt(v)}</b></div>` }).join('')}</div>`;
    const list = r.list || [];
    $('#rvPod').innerHTML = [1, 0, 2].map(i => { const x = list[i]; return `<div class="pod p${i + 1} ${x ? '' : 'empty'}"><div class="who">${x ? esc(x.nickname) : '-'}</div>
      <div class="amt">${x ? pctTxt(x.ret) : '&nbsp;'}</div><div class="pct">${x ? won(x.value) + '원' : '&nbsp;'}</div><div class="block">${i + 1}</div></div>` }).join('');
    $('#rvList').innerHTML = list.slice(3).map((x, k) => `<li><b>${k + 4}</b><span class="n">${esc(x.nickname)}</span><span class="s">${pctTxt(x.ret)}</span><span class="p">${won(x.value)}원</span></li>`).join('');
  }

  F.views.invest = { init() {}, show() { intro(); side(); } };
  F.views.reveal = {
    init() { $('#rvFull').onclick = async () => { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen() } catch (e) { } }; },
    show() { drawReveal(); clearInterval(rvTimer); rvTimer = setInterval(() => { if (F.current === 'reveal') drawReveal(); else clearInterval(rvTimer); }, 10000); }
  };
  F.investProducts = S.products;
})();
