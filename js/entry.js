/* 입구: 참가 카드에 지갑 발급 */
(() => {
  const { $, esc, won, api, store, msg, fmtTime } = F;
  let card = null;
  const curId = () => F.cleanId(card.input.value);

  /* 목록 지우기: 이 기기에 남은 메모만 비워요. 구글 시트의 지갑은 그대로. 실수 방지로 3초 안에 두 번 눌러야 지워져요 */
  let armT = 0;
  function disarm() { clearTimeout(armT); armT = 0; $('#enLogDel').textContent = '목록 지우기'; }
  function clearLog() {
    if (!armT) { $('#enLogDel').textContent = '한 번 더 누르면 지워요'; armT = setTimeout(disarm, 3000); return; }
    store.del('entry_log'); paintLog('목록을 비웠어요. 만든 지갑은 그대로 있어요.');
  }
  function paintLog(emptyMsg) {
    const log = store.get('entry_log', []);
    disarm(); $('#enLogDel').classList.toggle('hide', !log.length);
    $('#enLog').innerHTML = log.length ? log.slice(0, 40).map(x => `<li><span class="n">${esc(x.id)}번 · ${esc(x.nick)}</span><span class="s">${fmtTime(x.t)}</span></li>`).join('') : `<li class="muted" style="display:block">${emptyMsg || '아직 만든 지갑이 없어요.'}</li>`;
  }
  async function stats() {
    $('#enStats').innerHTML = '<div><small>불러오는 중</small><b>…</b></div>';
    const r = await api('stats');
    if (!r.ok) { $('#enStats').innerHTML = `<div style="grid-column:1/-1"><small>${esc(r.msg)}</small></div>`; return; }
    $('#enStats').innerHTML = `<div><small>만든 지갑</small><b>${r.issued}장</b></div><div><small>정산 완료</small><b>${r.settled}명</b></div>
      <div style="grid-column:1/-1"><small>아직 게임 중인 사람들의 돈 합계</small><b>${won(r.circulating)}원</b></div>`;
  }
  function ready() { $('#enGo').disabled = false; }
  async function issue() {
    const nick = $('#enNick').value.trim(), cardId = curId();
    if (!cardId) { msg($('#enMsg'), 'err', '먼저 카드 QR을 찍거나 카드 번호를 넣어 주세요.'); card.focus(); return; }
    if (!nick) { msg($('#enMsg'), 'err', '닉네임을 적어 주세요.'); $('#enNick').focus(); return; }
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
      card = F.cardInput('entry', id => { card.set(id); msg($('#enMsg'), '', `${id}번 카드예요. 닉네임을 적고 지갑 만들기를 누르세요.`); ready(); $('#enNick').focus(); }, '선택');
      card.input.addEventListener('input', ready);
      $('#enNick').addEventListener('input', ready);
      $('#enNick').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); issue(); } });
      $('#enGo').onclick = issue;
      $('#enRefresh').onclick = stats;
      $('#enLogDel').onclick = clearLog;
    },
    show() { paintLog(); stats(); card.focus(); }
  };
})();
