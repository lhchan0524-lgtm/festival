/* 공통 도구: 서버 통신, PIN, 카드 번호 입력, QR 스캔 */
window.F = (() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = n => Math.round(Number(n) || 0).toLocaleString('ko-KR');
  const digits = v => +String(v).replace(/[^0-9]/g, '') || 0;
  const sign = n => (n >= 0 ? '+' : '−') + won(Math.abs(n));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } },
    del(k) { try { localStorage.removeItem(k) } catch (e) { } }
  };
  const cfg = window.FESTIVAL_CONFIG || {};
  const apiUrl = String(cfg.apiUrl || '').trim();
  const isMock = apiUrl === 'mock';
  const state = { start: 100000, role: store.get('fest_role', null), limits: { anchor: 1, stock: 1, blackjack: 3, invest: 1 } };
  /* 이 카드가 이 게임을 몇 번 더 할 수 있는지 (wallet 응답의 played 목록 기준) */
  const playsLeft = (booth, played) => (state.limits[booth] || 1) - (played || []).filter(b => b === booth).length;

  /* ---------- PIN ---------- */
  const getPin = () => store.get('fest_pin', '');
  function setPin(pin, role) { store.set('fest_pin', pin); store.set('fest_role', role); state.role = role; paintPin(); }
  function clearPin() { store.del('fest_pin'); store.del('fest_role'); state.role = null; paintPin(); }
  function paintPin() {
    const b = $('#pinBtn'); if (!b) return;
    b.textContent = state.role === 'admin' ? '관리자 PIN 입력됨' : state.role === 'staff' ? '운영자 PIN 입력됨' : 'PIN 입력';
  }
  let pinWaiters = [];
  function askPin(msg) {
    const d = $('#pinDlg');
    $('#pinMsg').innerHTML = msg ? `<p class="err">${esc(msg)}</p>` : '';
    $('#pinIn').value = '';
    if (!d.open) d.showModal();
    setTimeout(() => $('#pinIn').focus(), 50);
    return new Promise(res => pinWaiters.push(res));
  }
  async function submitPin() {
    const pin = $('#pinIn').value.trim();
    if (!pin) return;
    $('#pinMsg').innerHTML = '<p class="muted"><span class="spinner"></span>확인 중…</p>';
    const r = await rawApi('auth', { pin });
    if (!r.ok) { $('#pinMsg').innerHTML = `<p class="err">${esc(r.msg)}</p>`; return; }
    setPin(pin, r.role);
    $('#pinDlg').close();
    const w = pinWaiters; pinWaiters = []; w.forEach(f => f(true));
  }

  /* ---------- 서버 통신 ---------- */
  async function rawApi(action, data) {
    if (!apiUrl) return { ok: false, code: 'NO_API', msg: 'config.js에 구글 앱스 스크립트 주소가 아직 없어요.' };
    if (isMock) return window.MockServer(action, data);
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action }, data)), signal: ctl.signal, redirect: 'follow' });
      const j = await r.json();
      return j;
    } catch (e) {
      return { ok: false, code: 'NETWORK', msg: e.name === 'AbortError' ? '서버 응답이 너무 늦어요. 다시 눌러 주세요.' : '인터넷 연결을 확인해 주세요.' };
    } finally { clearTimeout(tm); }
  }
  /* PIN이 필요한 요청: PIN이 없거나 틀리면 입력 창을 띄운 뒤 한 번 더 시도 */
  async function api(action, data = {}) {
    if (!getPin()) { await askPin(); }
    let r = await rawApi(action, Object.assign({}, data, { pin: getPin() }));
    if (r.code === 'BAD_PIN') { clearPin(); await askPin('PIN이 바뀌었거나 틀렸어요. 다시 입력해 주세요.'); r = await rawApi(action, Object.assign({}, data, { pin: getPin() })); }
    return r;
  }
  async function ping() {
    const p = $('#connPill');
    const r = await rawApi('ping', {});
    if (r.ok) {
      state.start = r.start; if (r.limits) state.limits = r.limits;
      document.querySelectorAll('#startAmt,.startTxt').forEach(e => e.textContent = won(r.start) + '원');
      p.textContent = isMock ? '연습 모드 (이 기기에만 저장)' : '서버 연결됨';
      p.classList.toggle('warn', isMock);
    } else { p.textContent = r.code === 'NO_API' ? '서버 주소 설정 필요' : '서버 연결 안 됨'; p.classList.add('warn'); }
    return r;
  }

  /* ---------- 카드 번호 입력 (키보드·USB 스캐너·카메라) ---------- */
  const cleanId = v => String(v || '').trim().replace(/^.*[=/]/, '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 20);
  /* 스테이션 = 게임 이름 + 패드 번호. 운영자 휴대폰이 같은 스테이션으로 카드 번호를 보내면 이 패드에 자동 입력돼요. */
  const padNo = () => store.get('fest_pad', '1');
  const stationOf = key => key + '-' + padNo();
  const STATION_NAMES = { entry: '입구', anchor: '앵커 게임', stock: '배율 주식', blackjack: '블랙잭', invest: '모의투자', settle: '최종 정산', admin: '관리' };
  const stationLabel = st => { const [k, n] = String(st).split('-'); return (STATION_NAMES[k] || k) + ' ' + (n || '1') + '번 패드'; };
  function cardInput(key, onSubmit, label = '확인') {
    const box = document.querySelector(`[data-card="${key}"]`);
    box.innerHTML = `<div class="money"><input inputmode="numeric" autocomplete="off" placeholder="카드 번호" aria-label="참가 카드 번호"></div>
      <button type="button" class="btn ghost" data-cam>카메라</button><button type="button" class="btn" data-go>${esc(label)}</button>`;
    const note = document.createElement('p'); note.className = 'muted linknote'; box.after(note);
    const inp = box.querySelector('input');
    const go = () => { const id = cleanId(inp.value); if (id) onSubmit(id); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    box.querySelector('[data-go]').onclick = go;
    box.querySelector('[data-cam]').onclick = () => scan(v => { inp.value = v; go(); });
    /* 휴대폰에서 보낸 카드 번호 받기: 이 입력칸이 화면에 보일 때만 2초마다 확인 */
    let busy = false;
    const timer = setInterval(async () => {
      if (!document.body.contains(inp)) { clearInterval(timer); note.remove(); return; }
      const st = stationOf(key);
      const visible = inp.offsetParent !== null && F.current === key && document.visibilityState === 'visible' && !document.querySelector('dialog[open]');
      note.textContent = getPin() && apiUrl ? `휴대폰 스캐너 연결: ${stationLabel(st)} (휴대폰에서 이 패드를 고르고 QR을 찍으면 자동으로 들어와요)` : '';
      if (!visible || busy || !getPin() || !apiUrl) return;
      busy = true;
      const r = await rawApi('pull', { pin: getPin(), station: st });
      busy = false;
      if (r.ok && r.id && document.body.contains(inp)) { inp.value = r.id; if (navigator.vibrate) navigator.vibrate(40); go(); }
    }, 2000);
    return { input: inp, focus: () => inp.focus(), clear: () => { inp.value = ''; }, set: v => { inp.value = v; } };
  }

  /* ---------- QR 스캔 ---------- */
  let stream = null, facing = 'environment', scanCb = null, raf = 0, detector = null, keepOpen = false, lastId = '', lastT = 0;
  /* keep: true 이면 카메라를 닫지 않고 계속 찍어요 (휴대폰 스캐너용). cb 가 돌려준 문장을 화면에 보여 줘요. */
  async function scan(cb, opts = {}) {
    scanCb = cb; keepOpen = !!opts.keep; lastId = ''; lastT = 0;
    const d = $('#scanDlg'); d.showModal();
    $('#scanMsg').textContent = '카드의 QR을 노란 네모 안에 맞춰 주세요.';
    await startCam();
  }
  async function startCam() {
    stopCam();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
    } catch (e) {
      $('#scanMsg').textContent = '카메라를 열 수 없어요. 브라우저의 카메라 권한을 허용하거나 번호를 직접 입력해 주세요.';
      return;
    }
    const v = $('#scanVid'); v.srcObject = stream; await v.play().catch(() => { });
    if (!detector && 'BarcodeDetector' in window) { try { detector = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; } }
    const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true });
    let busy = false;
    const tick = async () => {
      raf = requestAnimationFrame(tick);
      if (busy || v.readyState < 2) return;
      busy = true;
      try {
        let text = null;
        if (detector) { const r = await detector.detect(v); if (r[0]) text = r[0].rawValue; }
        else if (window.jsQR) {
          const w = Math.min(640, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth);
          c.width = w; c.height = h; ctx.drawImage(v, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h); const r = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
          if (r) text = r.data;
        }
        const id = text && cleanId(text);
        if (id && keepOpen) {
          if (!(id === lastId && Date.now() - lastT < 5000)) {
            lastId = id; lastT = Date.now(); if (navigator.vibrate) navigator.vibrate(60);
            $('#scanMsg').textContent = id + '번 보내는 중…';
            const m = await scanCb(id); $('#scanMsg').textContent = m || '';
          }
        } else if (id) { const f = scanCb; closeScan(); if (navigator.vibrate) navigator.vibrate(60); f && f(id); }
      } catch (e) { }
      busy = false;
    };
    tick();
  }
  function stopCam() { cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }
  function closeScan() { stopCam(); const d = $('#scanDlg'); if (d.open) d.close(); }

  /* ---------- 화면 안내 ---------- */
  function msg(el, kind, text) { el.innerHTML = text ? `<p class="${kind === 'ok' ? 'okbox' : kind === 'err' ? 'err' : 'muted'}">${kind === 'wait' ? '<span class="spinner"></span>' : ''}${esc(text)}</p>` : ''; }
  const fmtTime = t => t ? new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
  const BOOTH_NAMES = { anchor: '앵커 게임', stock: '배율 주식', blackjack: '블랙잭', invest: '모의투자', entry: '입구', exit: '정산', admin: '관리자' };

  function init() {
    $('#pinBtn').onclick = () => askPin();
    $('#pinOk').onclick = submitPin;
    $('#pinIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitPin(); } });
    $('#pinOut').onclick = () => { clearPin(); $('#pinMsg').innerHTML = '<p class="muted">이 기기의 PIN을 지웠어요.</p>'; };
    const pad = $('#padNo'); if (pad) { pad.value = padNo(); pad.onchange = () => store.set('fest_pad', pad.value); }
    $('#pinClose').onclick = () => { $('#pinDlg').close(); const w = pinWaiters; pinWaiters = []; w.forEach(f => f(false)); };
    $('#scanClose').onclick = closeScan;
    $('#scanDlg').addEventListener('close', stopCam);
    $('#scanFlip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; startCam(); };
    paintPin();
  }

  return { $, esc, won, digits, sign, store, api, rawApi, ping, askPin, getPin, state, isMock, cardInput, scan, msg, fmtTime, BOOTH_NAMES, STATION_NAMES, stationLabel, padNo, playsLeft, init, views: {} };
})();
