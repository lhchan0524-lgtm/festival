/* 최종 정산 + 명예의 전당 */
(() => {
  const { $, esc, won, sign, store, api, rawApi, msg, state } = F;
  const DEF_T = `300000, 1등 상품 (봉지 과자 1개)
200000, 2등 상품 (오예스 1개)
130000, 3등 상품 (자유 시간 2개)
1, 참가상 (하리보 젤리)`;
  let tiersTxt = store.get('set_tiers_w2', DEF_T); // w2: 상품이 바뀌어서, 패드에 저장해 둔 예전 목록은 쓰지 않아요
  const parseTiers = t => t.split('\n').map(l => l.split(',').map(s => s.trim())).filter(a => a[1] && a[0] !== '' && !isNaN(+a[0])).map(a => ({ min: +a[0], name: a.slice(1).join(', ') })).sort((a, b) => b.min - a.min);
  const tierOf = m => parseTiers(tiersTxt).find(t => m >= t.min);
  const pct = m => (m - state.start) / state.start * 100;
  const pctTxt = m => { const p = pct(m); return (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(1) + '%' };
  let hallData = { list: [], issued: 0, settledCount: 0 }, card = null;

  async function loadHall() {
    const r = await rawApi('hall', { limit: 300 });
    if (r.ok) { hallData = r; state.start = r.start; return true; }
    return false;
  }

  /* ---------- 정산 화면 ---------- */
  function paintTiers(m) {
    const tr = m == null ? null : tierOf(m);
    $('#stTiers').innerHTML = parseTiers(tiersTxt).map(t => `<li class="${tr === t ? 'me' : ''}"><span>${esc(t.name)}</span><b>${won(t.min)}원 이상</b></li>`).join('');
  }
  async function lookup(id) {
    const box = $('#stBox');
    msg(box, 'wait', `${id}번 카드를 확인하는 중…`);
    const r = await api('wallet', { id });
    if (!r.ok) { msg(box, 'err', r.msg); card.clear(); card.focus(); paintTiers(); return; }
    const w = r.wallet, m = w.balance;
    if (w.settled) { msg(box, 'err', `${w.id}번 ${w.nickname} 님은 이미 정산했어요. 최종 금액 ${won(w.final)}원.`); card.clear(); paintTiers(w.final); return; }
    const tr = tierOf(m), rank = hallData.list.filter(x => x.final >= m).length + 1;
    const pend = r.pending.length ? `<p class="err">끝나지 않은 게임이 있어요: ${r.pending.map(p => esc(F.BOOTH_NAMES[p.booth] || p.booth)).join(', ')}. 그 게임을 먼저 마무리해 주세요.</p>` : '';
    const notPlayed = ['anchor', 'stock', 'blackjack', 'roulette', 'timer', 'invest'].filter(b => !r.played.includes(b)).map(b => F.BOOTH_NAMES[b]);
    box.innerHTML = `<div class="result"><p class="lab">${esc(w.nickname)} 님(${esc(w.id)}번)의 최종 금액</p><div class="amt">${won(m)}원</div>
      <dl class="rows"><div><dt>수익률</dt><dd class="${m >= state.start ? 'okc' : 'badc'}">${pctTxt(m)} (${sign(m - state.start)}원)</dd></div><div><dt>예상 순위</dt><dd>${rank}위</dd></div><div><dt>받을 상품</dt><dd>${tr ? esc(tr.name) : '없음'}</dd></div></dl></div>
      ${notPlayed.length ? `<p class="note">아직 안 한 게임: ${esc(notPlayed.join(', '))}. 정산하면 더 이상 참여할 수 없어요.</p>` : ''}
      ${pend}<div id="stMsg"></div>
      <div class="btns" style="margin-top:16px"><button class="btn primary" id="stGo" ${r.pending.length ? 'disabled' : ''}>정산하고 명예의 전당에 올리기</button><button class="btn ghost" id="stCancel">취소</button></div>`;
    paintTiers(m);
    $('#stCancel').onclick = reset;
    $('#stGo').onclick = async () => {
      $('#stGo').disabled = true; msg($('#stMsg'), 'wait', '정산하는 중…');
      const s = await api('settle', { id: w.id });
      if (!s.ok) { msg($('#stMsg'), 'err', s.msg); $('#stGo').disabled = false; return; }
      reset(); msg($('#stBox'), 'ok', `${s.nickname} 님 정산을 마쳤어요. 최종 ${won(s.final)}원 · ${s.total}명 중 ${s.rank}위 · ${tierOf(s.final)?.name || '상품 없음'}`);
      paintTiers(s.final); await loadHall(); paintList();
    };
  }
  function reset() { $('#stBox').innerHTML = ''; card.clear(); card.focus(); paintTiers(); }
  function paintList() {
    const list = hallData.list, all = list.length;
    const avg = all ? list.reduce((s, x) => s + pct(x.final), 0) / all : 0;
    $('#stSum').innerHTML = `<div><small>정산 인원</small><b>${hallData.settledCount}명</b></div><div><small>평균 수익률</small><b class="${avg >= 0 ? 'okc' : 'badc'}">${all ? (avg >= 0 ? '+' : '−') + Math.abs(avg).toFixed(1) + '%' : '-'}</b></div>`;
    $('#stList').innerHTML = all ? list.map((x, k) => `<li><span class="n">${k + 1}. ${esc(x.nickname)}</span><span class="s">${won(x.final)}원</span><small><span class="${x.final >= state.start ? 'okc' : 'badc'}">${pctTxt(x.final)} · ${F.fmtTime(x.t)}</span></small></li>`).join('') : '<li class="muted" style="display:block">아직 정산한 참가자가 없어요.</li>';
  }

  /* ---------- 명예의 전당 ---------- */
  let lastNewest = null, hallTimer = 0;
  async function drawHall() {
    const ok = await loadHall();
    $('#hConn').textContent = ok ? `마지막 갱신 ${new Date().toLocaleTimeString('ko-KR')}` : '서버 연결을 다시 시도하는 중…';
    if (!ok) return;
    const list = hallData.list, all = hallData.settledCount;
    const best = list[0], avg = list.length ? list.reduce((s, x) => s + pct(x.final), 0) / list.length : 0;
    $('#hSub').textContent = `경제 카지노 · ${won(state.start)}원으로 시작해서 가장 많이 불린 사람`;
    $('#hStats').innerHTML = `<div><small>도전자</small><b>${all}명</b></div><div><small>평균 수익률</small><b>${list.length ? (avg >= 0 ? '+' : '−') + Math.abs(avg).toFixed(1) + '%' : '-'}</b></div><div><small>최고 수익률</small><b>${best ? pctTxt(best.final) : '-'}</b></div>`;
    $('#hPod').innerHTML = [1, 0, 2].map(i => { const x = list[i]; return `<div class="pod p${i + 1} ${x ? '' : 'empty'}"><div class="who">${x ? esc(x.nickname) : '도전 대기'}</div>
      <div class="amt">${x ? won(x.final) + '원' : '&nbsp;'}</div><div class="pct">${x ? pctTxt(x.final) : '&nbsp;'}</div><div class="block">${i + 1}</div></div>` }).join('');
    const newest = list.length ? Math.max(...list.map(x => x.t || 0)) : 0;
    const rest = list.slice(3);
    $('#hList').innerHTML = rest.length ? rest.map((x, k) => `<li class="${x.t === newest && lastNewest !== null && newest !== lastNewest ? 'new' : ''}"><b>${k + 4}</b><span class="n">${esc(x.nickname)}</span><span class="s">${won(x.final)}원</span><span class="p">${pctTxt(x.final)}</span></li>`).join('') : '<li class="empty">4위부터는 여기에 차례로 나와요.</li>';
    lastNewest = newest;
  }
  /* 4위 이하 목록 자동 스크롤 */
  function autoScroll() {
    const w = $('#hWrap'); let pause = performance.now() + 3000, acc = 0;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const step = now => {
      if (F.current === 'hall' && !reduce.matches && w.scrollHeight > w.clientHeight + 4 && now > pause) {
        acc += 0.6; if (acc >= 1) { w.scrollTop += Math.floor(acc); acc %= 1 }
        if (w.scrollTop + w.clientHeight >= w.scrollHeight - 1) { pause = now + 3500; setTimeout(() => { w.scrollTop = 0; pause = performance.now() + 3000 }, 3000) }
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    ['wheel', 'touchstart'].forEach(ev => w.addEventListener(ev, () => { pause = performance.now() + 6000 }, { passive: true }));
  }

  F.views.settle = {
    init() {
      card = F.cardInput('settle', lookup);
      $('#stCopy').onclick = async e => {
        const txt = hallData.list.map((x, k) => `${k + 1}\t${x.nickname}\t${x.final}\t${pctTxt(x.final)}\t${new Date(x.t).toLocaleString('ko-KR')}`).join('\n');
        try { await navigator.clipboard.writeText('순위\t닉네임\t최종 금액\t수익률\t정산 시각\n' + txt); e.target.textContent = '복사했어요' } catch (err) { e.target.textContent = '복사 실패' }
        setTimeout(() => e.target.textContent = '기록 복사', 2000);
      };
      $('#hFull').onclick = async () => { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen() } catch (e) { } };
      autoScroll();
      setInterval(() => { if (F.current === 'settle') loadHall().then(ok => ok && paintList()); }, 20000);
    },
    async show() { paintTiers(); card.focus(); if (await loadHall()) paintList(); },
    settings: {
      fill(def) { $('#sTiers').value = def ? DEF_T : tiersTxt; },
      save() {
        if (!parseTiers($('#sTiers').value).length) return '상품 기준을 한 줄 이상 "금액, 상품명" 형식으로 입력해 주세요.';
        tiersTxt = $('#sTiers').value; store.set('set_tiers_w2', tiersTxt); paintTiers(); return '저장했어요.';
      }
    }
  };
  F.views.hall = {
    init() {},
    show() { drawHall(); clearInterval(hallTimer); hallTimer = setInterval(() => { if (F.current === 'hall') drawHall(); else clearInterval(hallTimer); }, 10000); }
  };
})();
