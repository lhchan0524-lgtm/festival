/* 입구: 참가 카드에 지갑 발급 */
(() => {
  const { $, esc, won, api, store, msg, fmtTime } = F;
  let card = null;
  const curId = () => card.input.value.trim().replace(/[^0-9A-Za-z-]/g, '').slice(0, 20);

  function paintLog() {
    const log = store.get('entry_log', []);
    $('#enLog').innerHTML = log.length ? log.slice(0, 40).map(x => `<li><span class="n">${esc(x.id)}번 · ${esc(x.nick)}</span><span class="s">${fmtTime(x.t)}</span></li>`).join('') : '<li class="muted" style="display:block">아직 발급한 카드가 없어요.</li>';
  }
  async function stats() {
    $('#enStats').innerHTML = '<div><small>불러오는 중</small><b>…</b></div>';
    const r = await api('stats');
    if (!r.ok) { $('#enStats').innerHTML = `<div style="grid-column:1/-1"><small>${esc(r.msg)}</small></div>`; return; }
    $('#enStats').innerHTML = `<div><small>발급한 카드</small><b>${r.issued}장</b></div><div><small>정산 완료</small><b>${r.settled}명</b></div>
      <div style="grid-column:1/-1"><small>아직 게임 중인 사람들의 돈 합계</small><b>${won(r.circulating)}원</b></div>`;
  }
  function ready() { $('#enGo').disabled = !(curId() && $('#enNick').value.trim()); }
  async function issue() {
    const nick = $('#enNick').value.trim(), cardId = curId(); if (!cardId || !nick) return;
    $('#enGo').disabled = true; msg($('#enMsg'), 'wait', '지갑을 만드는 중…');
    const r = await api('issue', { id: cardId, nickname: nick });
    if (!r.ok) { msg($('#enMsg'), 'err', r.msg); ready(); return; }
    msg($('#enMsg'), 'ok', `${r.wallet.id}번 · ${r.wallet.nickname} 님 지갑에 ${won(r.wallet.balance)}원이 들어갔어요. 카드를 돌려주세요.`);
    const log = store.get('entry_log', []); log.unshift({ id: r.wallet.id, nick: r.wallet.nickname, t: Date.now() }); store.set('entry_log', log.slice(0, 300));
    paintLog(); card.clear(); $('#enNick').value = ''; ready(); card.focus();
    stats();
  }
  F.views.entry = {
    init() {
      card = F.cardInput('entry', id => { card.set(id); msg($('#enMsg'), '', `${id}번 카드 · 닉네임을 입력하고 발급을 누르세요.`); ready(); $('#enNick').focus(); }, '선택');
      card.input.addEventListener('input', ready);
      $('#enNick').addEventListener('input', ready);
      $('#enNick').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (!$('#enGo').disabled) issue(); } });
      $('#enGo').onclick = issue;
      $('#enRefresh').onclick = stats;
    },
    show() { paintLog(); stats(); card.focus(); }
  };
})();
