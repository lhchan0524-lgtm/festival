/* 운영자 휴대폰 스캐너: QR을 찍어 고른 패드로 카드 번호 보내기 */
(() => {
  const { $, esc, store, api, msg, STATION_NAMES, stationLabel } = F;
  const TARGETS = ['entry', 'anchor', 'stock', 'blackjack', 'roulette', 'timer', 'invest', 'settle', 'admin'];
  const station = () => $('#phBooth').value + '-' + $('#phPad').value;

  function paintLog() {
    const log = store.get('phone_log', []);
    $('#phLog').innerHTML = log.length ? log.slice(0, 30).map(x => `<li><span class="n">${esc(x.id)}번 → ${esc(stationLabel(x.st))}</span><span class="s ${x.ok ? 'okc' : 'badc'}">${x.ok ? '보냄' : '실패'}</span><small><span>${F.fmtTime(x.t)}</span></small></li>`).join('') : '<li class="muted" style="display:block">아직 보낸 카드가 없어요.</li>';
  }
  async function send(id) {
    const st = station();
    const r = await api('push', { station: st, id });
    const log = store.get('phone_log', []); log.unshift({ id, st, ok: r.ok, t: Date.now() }); store.set('phone_log', log.slice(0, 200)); paintLog();
    const text = r.ok ? `${id}번 → ${stationLabel(st)}로 보냈어요. 다음 카드를 비춰 주세요.` : `보내지 못했어요: ${r.msg}`;
    msg($('#phMsg'), r.ok ? 'ok' : 'err', text);
    return { ok: r.ok, text: r.ok ? `${stationLabel(st)}로 보냈어요` : (r.msg || '다시 해 주세요') }; // 카메라 화면에 크게 띄울 문장
  }
  function paintCam() {
    const f = F.getFacing();
    document.querySelectorAll('#v-phone [data-cam]').forEach(b => b.setAttribute('aria-checked', b.dataset.cam === f));
    $('#phCamTip').textContent = f === 'user'
      ? '휴대폰을 거치대나 필통에 기대 세워서 화면이 참가자 쪽을 보게 두세요. 참가자가 카드 QR을 화면에서 15~25cm 떨어뜨려 비추면 돼요. 읽히면 초록 화면이 떠서 참가자도 바로 알 수 있어요.'
      : '휴대폰을 들고 카드의 QR을 노란 네모 안에 맞춰 찍어요.';
  }
  F.views.phone = {
    paintCam,
    init() {
      document.querySelectorAll('#v-phone [data-cam]').forEach(b => b.onclick = () => { F.setFacing(b.dataset.cam); paintCam(); });
      paintCam();
      $('#phBooth').innerHTML = TARGETS.map(k => `<option value="${k}">${esc(STATION_NAMES[k])}</option>`).join('');
      const saved = store.get('phone_target', { booth: 'anchor', pad: '1' });
      $('#phBooth').value = saved.booth; $('#phPad').value = saved.pad;
      const keep = () => store.set('phone_target', { booth: $('#phBooth').value, pad: $('#phPad').value });
      $('#phBooth').onchange = keep; $('#phPad').onchange = keep;
      $('#phScan').onclick = async () => { if (!F.getPin()) { const ok = await F.askPin(); if (!ok) return; } F.scan(send, { keep: true }); };
      const manual = () => { const id = F.cleanId($('#phId').value); if (id) { send(id); $('#phId').value = ''; } };
      $('#phSend').onclick = manual;
      $('#phId').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); manual(); } });
    },
    show() { paintLog(); }
  };
})();
