/* 관리자: 카드 조회·잔액 조정·정산 취소·참여 기록 삭제 */
(() => {
  const { $, esc, won, sign, api, msg, state, BOOTH_NAMES } = F;
  let card = null, curId = '';
  const armed = {};
  function confirmBtn(btn, label, fn) {
    btn.onclick = () => {
      if (!armed[btn.id]) { armed[btn.id] = 1; btn.textContent = '한 번 더 누르면 실행'; setTimeout(() => { armed[btn.id] = 0; btn.textContent = label }, 3000); return; }
      armed[btn.id] = 0; btn.textContent = label; fn();
    };
  }
  async function stats() {
    const el = $('#adStats'); el.innerHTML = '<p class="muted"><span class="spinner"></span>불러오는 중…</p>';
    const r = await api('stats');
    if (!r.ok) { msg(el, 'err', r.msg); return; }
    el.innerHTML = `<div class="stats"><div><small>발급</small><b>${r.issued}장</b></div><div><small>정산</small><b>${r.settled}명</b></div><div style="grid-column:1/-1"><small>게임 중인 돈 합계</small><b>${won(r.circulating)}원</b></div></div>
      <table><thead><tr><th>부스</th><th>참여</th><th>손익</th></tr></thead><tbody>
      ${Object.entries(r.booths).map(([b, s]) => `<tr><td>${esc(BOOTH_NAMES[b] || b)}${s.pending ? ` <span class="badc">(진행 중 ${s.pending})</span>` : ''}</td><td>${s.plays}</td><td class="${s.bet - s.pay >= 0 ? 'okc' : 'badc'}">${sign(s.bet - s.pay)}</td></tr>`).join('')}
      </tbody></table><p class="note">부스 손익은 받은 돈에서 돌려준 돈을 뺀 금액이에요.</p>`;
  }
  async function lookup(id) {
    curId = id;
    const box = $('#adBox');
    if (state.role !== 'admin') { msg(box, 'err', '관리자 PIN으로 바꿔야 쓸 수 있어요. 위쪽 PIN 버튼을 눌러 관리자 PIN을 입력하세요.'); return; }
    msg(box, 'wait', `${id}번 기록을 불러오는 중…`);
    const r = await api('history', { id });
    if (!r.ok) { msg(box, 'err', r.msg); return; }
    const w = r.wallet;
    box.innerHTML = `<div class="wal"><span><b>${esc(w.nickname)}</b> <span class="muted">${esc(w.id)}번 · ${w.settled ? `정산 완료 (최종 ${won(w.final)}원)` : '게임 중'}</span></span><span class="bal">${won(w.balance)}원</span></div>
      <div id="adMsg"></div>
      <h3 class="sec">잔액 조정</h3>
      <div class="two"><label class="field">금액 (빼려면 앞에 −)<input id="adAmt" inputmode="numeric" placeholder="예: 5000 또는 -5000"></label><label class="field">사유<input id="adMemo" maxlength="60" placeholder="예: 앵커 게임 입력 실수"></label></div>
      <div class="btns" style="margin-bottom:16px"><button class="btn primary" id="adAdj">조정하기</button>${w.settled ? '<button class="btn ghost" id="adUns">정산 취소</button>' : ''}</div>
      <h3 class="sec">게임 참여 기록</h3>
      ${r.plays.length ? `<table><thead><tr><th>부스</th><th>상태</th><th>베팅</th><th>지급</th></tr></thead><tbody>${r.plays.map(p => `<tr><td>${esc(BOOTH_NAMES[p.booth] || p.booth)}</td><td>${esc(p.status)}</td><td>${won(p.bet)}</td><td>${p.pay == null ? '-' : won(p.pay)}</td></tr>`).join('')}</tbody></table>
      <div class="cardin" style="margin-top:10px"><select id="adBooth">${[...new Set(r.plays.map(p => p.booth))].map(b => `<option value="${esc(b)}">${esc(BOOTH_NAMES[b] || b)}</option>`).join('')}</select><button class="btn ghost" id="adReset">이 게임 기록 지우기</button></div>
      <p class="note">기록을 지우면 그 게임을 다시 할 수 있어요. 진행 중이던 게임은 건 돈을 돌려줘요.</p>` : '<p class="muted">아직 참여한 게임이 없어요.</p>'}
      <h3 class="sec">거래 내역</h3>
      <div class="scroll"><table><thead><tr><th>시각</th><th>부스</th><th>종류</th><th>금액</th><th>잔액</th></tr></thead><tbody>
      ${r.tx.map(t => `<tr><td>${F.fmtTime(t.t)}${t.memo ? `<br><span class="muted">${esc(t.memo)}</span>` : ''}</td><td>${esc(BOOTH_NAMES[t.booth] || t.booth)}</td><td>${esc(t.type)}</td><td>${sign(+t.amount)}</td><td>${won(t.after)}</td></tr>`).join('')}
      </tbody></table></div>`;
    $('#adAdj').onclick = async () => {
      const raw = $('#adAmt').value.trim(), neg = /^[-−]/.test(raw), d = (neg ? -1 : 1) * F.digits(raw);
      if (!d) { msg($('#adMsg'), 'err', '조정 금액을 입력해 주세요.'); return; }
      const a = await api('adjust', { id: curId, delta: d, memo: $('#adMemo').value.trim() });
      a.ok ? lookup(curId).then(() => msg($('#adMsg'), 'ok', `${sign(d)}원을 조정했어요. 잔액 ${won(a.balance)}원`)) : msg($('#adMsg'), 'err', a.msg);
    };
    if ($('#adUns')) confirmBtn($('#adUns'), '정산 취소', async () => { const a = await api('unsettle', { id: curId }); a.ok ? lookup(curId).then(() => msg($('#adMsg'), 'ok', '정산을 취소했어요. 명예의 전당에서도 빠져요.')) : msg($('#adMsg'), 'err', a.msg); });
    if ($('#adReset')) confirmBtn($('#adReset'), '이 게임 기록 지우기', async () => { const a = await api('resetPlay', { id: curId, booth: $('#adBooth').value }); a.ok ? lookup(curId).then(() => msg($('#adMsg'), 'ok', `참여 기록을 지웠어요.${a.refund ? ` 건 돈 ${won(a.refund)}원을 돌려줬어요.` : ''}`)) : msg($('#adMsg'), 'err', a.msg); });
  }
  /* ---------- 모의투자 결과 공개 ---------- */
  async function investPanel(note) {
    const el = $('#adInvest'), P = F.investProducts || [];
    const r = await F.rawApi('investBoard', {});
    if (!r.ok) { msg(el, 'err', r.msg); return; }
    /* 이미 공개한 값이 있으면 그 값, 없으면 뉴스에 맞춰 정해 둔 수익률을 채워 둠(관리자 PIN을 넣은 기기에서만) */
    const pre = !r.returns && state.role === 'admin' ? F.investPreset() : null, R = r.returns || pre || {};
    el.innerHTML = `<p class="muted" style="margin-top:0">참여 ${r.count}명 · ${r.revealed ? '<b class="okc">공개됨</b>' : '발표 전'}</p>
      <p class="muted">${pre && Object.keys(pre).length ? '뉴스에 맞춘 수익률(%)을 채워 뒀어요. 축제가 끝나면 확인하고 <b>결과 공개</b>를 누르세요. 숫자는 고쳐도 돼요.' : state.role === 'admin' ? '축제가 끝나면 상품별 수익률(%)을 확인하고 공개하세요. 내린 상품은 앞에 −를 붙여요.' : '관리자 PIN을 넣으면 뉴스에 맞춘 수익률이 채워져요.'}</p>
      ${P.map(p => `<label class="field">${esc(p.name)}<input data-ret="${esc(p.key)}" inputmode="decimal" value="${R[p.key] != null ? esc(R[p.key]) : ''}" placeholder="예: 15 또는 -10"></label>`).join('')}
      <div id="adIvMsg">${note ? `<p class="okbox">${esc(note)}</p>` : ''}</div>
      <div class="btns"><button class="btn primary sm" id="adIvShow">결과 공개</button>${r.revealed ? '<button class="btn ghost sm" id="adIvHide">공개 취소</button>' : ''}</div>
      <a class="btn sm" href="#reveal" style="display:flex;margin:8px 0">결과 발표 화면 열기</a>
      <button class="btn ghost sm" id="adIvReset" style="width:100%">투자 기록 모두 지우기</button>`;
    const need = () => { if (state.role !== 'admin') { msg($('#adIvMsg'), 'err', '관리자 PIN이 필요해요.'); return false; } return true; };
    confirmBtn($('#adIvShow'), '결과 공개', async () => {
      if (!need()) return;
      const ret = {}; let bad = false;
      document.querySelectorAll('[data-ret]').forEach(i => { const v = i.value.trim().replace('−', '-'); if (v === '' || isNaN(+v)) bad = true; ret[i.dataset.ret] = +v; });
      if (bad) { msg($('#adIvMsg'), 'err', '모든 상품의 수익률을 숫자로 입력해 주세요.'); return; }
      const x = await api('investReveal', { returns: ret }); x.ok ? investPanel('결과를 공개했어요. 발표 화면에 순위가 나와요.') : msg($('#adIvMsg'), 'err', x.msg);
    });
    if ($('#adIvHide')) $('#adIvHide').onclick = async () => { if (!need()) return; const x = await api('investHide'); x.ok ? investPanel('공개를 취소했어요.') : msg($('#adIvMsg'), 'err', x.msg); };
    confirmBtn($('#adIvReset'), '투자 기록 모두 지우기', async () => { if (!need()) return; const x = await api('investReset'); x.ok ? investPanel('투자 기록을 모두 지웠어요.') : msg($('#adIvMsg'), 'err', x.msg); });
  }

  F.views.admin = {
    init() { card = F.cardInput('admin', lookup, '조회'); $('#adRefresh').onclick = stats; document.addEventListener('pinrole', () => { if (F.current === 'admin') investPanel(); }); },
    show() { card.focus(); stats(); investPanel(); }
  };
})();
