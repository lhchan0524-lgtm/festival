/* 공통 도구: 서버 통신, PIN, 카드 번호 입력, QR 스캔 */
window.F = (() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = n => Math.round(Number(n) || 0).toLocaleString('ko-KR');
  const digits = v => +String(v).replace(/[^0-9]/g, '') || 0;
  const sign = n => (n >= 0 ? '+' : '−') + won(Math.abs(n));
  const cfg = window.FESTIVAL_CONFIG || {};
  /* 주소에 ?mock=1 을 붙이면 구글 서버 대신 이 기기 안에서만 도는 연습 모드로 열려요 (리허설·사전 연습용) */
  const mockParam = /[?&]mock=1\b/.test(location.search);
  const apiUrl = mockParam ? 'mock' : String(cfg.apiUrl || '').trim();
  const isMock = apiUrl === 'mock';
  /* 연습 모드의 기기 저장값(PIN, 부스 기록, 설정 등)은 실제 운영 값과 섞이지 않게 따로 보관 */
  const pre = isMock ? 'mk_' : '';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(pre + k); return v ? JSON.parse(v) : d } catch (e) { return d } },
    set(k, v) { try { localStorage.setItem(pre + k, JSON.stringify(v)) } catch (e) { } },
    del(k) { try { localStorage.removeItem(pre + k) } catch (e) { } }
  };
  const state = { start: 100000, role: store.get('fest_role', null), limits: { anchor: 1, stock: 4, blackjack: 4, roulette: 4, timer: 4, invest: 1 } };
  /* 이 카드가 이 게임을 몇 번 더 할 수 있는지 (wallet 응답의 played 목록 기준) */
  const playsLeft = (booth, played) => (state.limits[booth] || 1) - (played || []).filter(b => b === booth).length;

  /* ---------- PIN ---------- */
  const getPin = () => store.get('fest_pin', '');
  function setPin(pin, role) { store.set('fest_pin', pin); store.set('fest_role', role); state.role = role; paintPin(); document.dispatchEvent(new Event('pinrole')); }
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
    $('#padNo').value = padNo(); $('#lockView').value = store.get('fest_lock', '');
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
    store.set('fest_pad', $('#padNo').value);
    const lock = $('#lockView').value; lock ? store.set('fest_lock', lock) : store.del('fest_lock');
    applyLock();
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
      p.textContent = isMock ? '연습 모드' : '서버 연결됨';
      p.classList.toggle('warn', isMock);
    } else { p.textContent = r.code === 'NO_API' ? '서버 주소 설정 필요' : '서버 연결 안 됨'; p.classList.add('warn'); }
    return r;
  }

  /* ---------- 화면 숫자 키패드 ----------
   패드에서 시스템 키보드가 화면을 가리지 않도록 입력칸은 inputmode="none" 으로 두고 이 키패드로 입력해요.
   USB 스캐너나 실제 키보드로 치는 것도 그대로 돼요. opts.money: 00·000 키 표시, opts.onEnter: 확인 키 */
  function numpad(input, opts = {}) {
    input.setAttribute('inputmode', 'none');
    input.setAttribute('autocomplete', 'off');
    const pad = document.createElement('div');
    pad.className = 'numpad' + (opts.compact ? ' compact' : '');
    /* 지우기 아이콘(SVG): 글꼴마다 모양이 다른 ⌫ 기호 대신 */
    const BKSP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="M17 9l-6 6M11 9l6 6"/></svg>';
    /* 4열 배치: 1 2 3 ⌫ / 4 5 6 전체지움 / 7 8 9 (000 또는 0) / 마지막 줄 0·확인 */
    const keys = opts.money ? ['1', '2', '3', '⌫', '4', '5', '6', 'C', '7', '8', '9', '000'] : ['1', '2', '3', '⌫', '4', '5', '6', 'C', '7', '8', '9', '0'];
    const label = k => k === '⌫' ? '지우기' : k === 'C' ? '모두 지우기' : k;
    const last = (opts.money ? `<button type="button" data-k="0" class="${opts.onEnter ? 'w2' : 'w4'}">0</button>` : '')
      + (opts.onEnter ? `<button type="button" data-k="OK" class="ok ${opts.money ? 'w2' : 'w4'}">${esc(opts.enterLabel || '확인')}</button>` : '');
    pad.innerHTML = keys.map(k => `<button type="button" data-k="${k}" class="${k === '⌫' || k === 'C' ? 'fn' : ''}" aria-label="${label(k)}">${k === 'C' ? '전체 지움' : k === '⌫' ? BKSP : k}</button>`).join('') + last;
    const max = opts.maxLen || 12;
    pad.addEventListener('pointerdown', e => e.preventDefault()); // 입력칸 포커스를 뺏지 않게
    pad.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const k = b.dataset.k;
      if (k === 'OK') { opts.onEnter && opts.onEnter(); return; }
      let d = String(input.value).replace(opts.money ? /[^0-9]/g : /[^0-9A-Za-z-]/g, '');
      if (k === '⌫') d = d.slice(0, -1);
      else if (k === 'C') d = '';
      else if ((d + k).length <= max) d = (opts.money && d === '' && k.startsWith('0')) ? '' : d + k;
      input.value = d;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    (opts.mount || input.closest('.money') || input).after(pad);
    return pad;
  }

  /* ---------- 카드 번호 입력 (키보드·USB 스캐너·카메라) ---------- */
  /* 카드 QR에는 '내 지갑' 주소(…/me.html#001.k7f3q2)가 들어 있어요. 운영진이 찍으면 카드 번호(001)만 읽어요. */
  const cleanId = v => { let s = String(v || '').trim(); const m = s.match(/me\.html.*?#([0-9A-Za-z-]+)/); if (m) s = m[1]; else s = s.replace(/^.*[=/#]/, ''); s = s.replace(/[^0-9A-Za-z-]/g, '').slice(0, 20); return /^[0-9]{1,3}$/.test(s) ? ('00' + s).slice(-3) : s; }; // 1·01·001 → 001
  /* 스테이션 = 게임 이름 + 패드 번호. 운영자 휴대폰이 같은 스테이션으로 카드 번호를 보내면 이 패드에 자동 입력돼요. */
  const padNo = () => store.get('fest_pad', '1');
  const stationOf = key => key + '-' + padNo();
  const STATION_NAMES = { entry: '입구', anchor: '앵커 게임', stock: '배율 주식', blackjack: '블랙잭', roulette: '룰렛', timer: '경제사 타이머', invest: '모의투자', settle: '최종 정산', admin: '관리' };
  const stationLabel = st => { const [k, n] = String(st).split('-'); return (STATION_NAMES[k] || k) + ' ' + (n || '1') + '번 패드'; };
  /* 게임 화면은 휴대폰 스캐너가 기본: 큰 '휴대폰으로 찍어 주세요' 안내만 보이고,
     번호 입력·카메라는 '휴대폰 없이 입력하기'를 눌렀을 때만 펼쳐져요(휴대폰이 안 될 때 대비). */
  const PHONE_FIRST = ['anchor', 'stock', 'blackjack', 'roulette', 'timer', 'invest'];
  const QR_ICO = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="13" y="3" width="22" height="42" rx="4"/><path d="M21 39h6"/><rect x="18" y="11" width="5" height="5"/><rect x="25" y="11" width="5" height="5"/><rect x="18" y="18" width="5" height="5"/><path d="M26 19h3v3"/></svg>';
  function cardInput(key, onSubmit, label = '확인') {
    const box = document.querySelector(`[data-card="${key}"]`);
    const phone = PHONE_FIRST.includes(key);
    const inputHtml = `<div class="money"><input inputmode="none" autocomplete="off" placeholder="카드 번호" aria-label="참가 카드 번호"></div>`;
    /* 게임 화면의 직접 입력은 QR이 안 될 때 쓰는 거라 키패드를 처음부터 펼쳐 둠(확인은 키패드 안에) */
    const manualHtml = phone ? `${inputHtml}<button type="button" class="btn ghost" data-cam>패드 카메라</button><div data-kpslot hidden></div>`
      : `${inputHtml}
      <button type="button" class="btn ghost" data-kp aria-expanded="false">번호 입력</button><button type="button" class="btn ghost" data-cam>카메라</button><button type="button" class="btn" data-go>${esc(label)}</button>`;
    box.classList.toggle('phone', phone);
    const card0 = box.closest('.card'); if (card0) card0.classList.remove('typing'); // 새 카드 화면은 설명 목록부터
    /* 직접 입력을 열면 휴대폰 안내 자리에 번호 칸과 키패드가 들어가고, 게임 설명 목록은 잠시 접어서 화면이 내려가지 않게 */
    box.innerHTML = phone ? `<div class="scanwait" data-sw>${QR_ICO}<div><b>휴대폰으로 카드 QR을 찍어 주세요</b><span data-st></span></div></div>
      <div class="cardin manual hide" data-man>${manualHtml}</div>
      <button type="button" class="linkbtn" data-manual aria-expanded="false">휴대폰 없이 입력하기</button>` : manualHtml;
    const host = phone ? box.querySelector('[data-man]') : box;
    const note = document.createElement('p'); note.className = 'muted linknote'; if (!phone) box.after(note);
    const inp = box.querySelector('input');
    const kp = numpad(inp, { mount: phone ? box.querySelector('[data-kpslot]') : host, maxLen: 20, onEnter: () => go(), enterLabel: label, compact: true });
    const kpBtn = box.querySelector('[data-kp]');
    if (phone) {
      const mb = box.querySelector('[data-manual]'), sw = box.querySelector('[data-sw]');
      const openManual = (open, keepWait) => {
        host.classList.toggle('hide', !open); sw.classList.toggle('hide', open && !keepWait);
        const card = box.closest('.card'); if (card && !keepWait) card.classList.toggle('typing', open);
        mb.setAttribute('aria-expanded', open); mb.textContent = open ? '휴대폰 스캔으로 돌아가기' : '휴대폰 없이 입력하기';
        if (open) { inp.value = ''; setTimeout(() => host.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); }
      };
      mb.onclick = () => openManual(host.classList.contains('hide'));
      /* 키보드나 USB 바코드 스캐너로 숫자를 치면 그때 직접 입력을 열어 숫자를 받아요(평소엔 접어 둠) */
      const onKey = e => {
        if (!document.body.contains(box)) { document.removeEventListener('keydown', onKey); return; }
        if (box.offsetParent === null || F.current !== key || document.querySelector('dialog[open]')) return;
        const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
        if (!/^[0-9]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault(); if (host.classList.contains('hide')) openManual(true);
        inp.value += e.key; inp.focus();
      };
      document.addEventListener('keydown', onKey);
    } else {
      kp.classList.add('hide');
      kpBtn.onclick = () => { const open = kp.classList.toggle('hide') === false; kpBtn.setAttribute('aria-expanded', open); kpBtn.textContent = open ? '키패드 닫기' : '번호 입력'; };
      inp.addEventListener('focus', () => { if (kp.classList.contains('hide') && matchMedia('(pointer: coarse)').matches) kpBtn.click(); });
    }
    const go = () => { const id = cleanId(inp.value); if (id) onSubmit(id); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    if (box.querySelector('[data-go]')) box.querySelector('[data-go]').onclick = go;
    box.querySelector('[data-cam]').onclick = () => scan(v => { inp.value = v; go(); });
    /* 휴대폰에서 보낸 카드 번호 받기: 이 입력칸이 화면에 보일 때만 2초마다 확인 */
    let busy = false;
    const timer = setInterval(async () => {
      if (!document.body.contains(inp)) { clearInterval(timer); note.remove(); return; }
      const st = stationOf(key);
      const visible = (phone ? box : inp).offsetParent !== null && F.current === key && document.visibilityState === 'visible' && !document.querySelector('dialog[open]');
      if (phone) {
        const ready = !!(getPin() && apiUrl), stEl = box.querySelector('[data-st]');
        const t = !apiUrl ? '서버 주소가 설정되지 않았어요.' : !getPin() ? '운영자 PIN을 넣어야 휴대폰에서 보낸 번호를 받을 수 있어요.' : `휴대폰 스캐너에서 '${stationLabel(st)}'를 고르고 찍으면 자동으로 들어와요.`;
        if (stEl && stEl.textContent !== t) stEl.textContent = t;
        box.querySelector('[data-sw]').classList.toggle('off', !ready);
      } else note.textContent = getPin() && apiUrl ? `휴대폰 스캐너 연결: ${stationLabel(st)} (휴대폰에서 이 패드를 고르고 QR을 찍으면 자동으로 들어와요)` : '';
      if (!visible || busy || !getPin() || !apiUrl) return;
      busy = true;
      const r = await rawApi('pull', { pin: getPin(), station: st });
      busy = false;
      if (r.ok && r.id && document.body.contains(inp)) { inp.value = r.id; if (navigator.vibrate) navigator.vibrate(40); go(); }
    }, 2000);
    if (phone) { const st = stationOf(key), stEl = box.querySelector('[data-st]'); const ready = !!(getPin() && apiUrl); stEl.textContent = !apiUrl ? '서버 주소가 설정되지 않았어요.' : !ready ? '운영자 PIN을 넣어야 휴대폰에서 보낸 번호를 받을 수 있어요.' : `휴대폰 스캐너에서 '${stationLabel(st)}'를 고르고 찍으면 자동으로 들어와요.`; box.querySelector('[data-sw]').classList.toggle('off', !ready); }
    return { input: inp, focus: () => { if (!matchMedia('(pointer: coarse)').matches) inp.focus(); }, clear: () => { inp.value = ''; }, set: v => { inp.value = v; } };
  }

  /* ---------- QR 스캔 ---------- */
  let stream = null, facing = store.get('cam_facing', 'environment'), scanCb = null, raf = 0, detector = null, keepOpen = false, lastId = '', lastT = 0;
  /* 카메라 방향: 'environment'(후면, 들고 찍기) / 'user'(전면, 휴대폰을 세워 두고 카드를 화면 쪽으로 비추기). 기기에 기억해 둬요 */
  const getFacing = () => facing;
  function setFacing(f) { facing = f === 'user' ? 'user' : 'environment'; store.set('cam_facing', facing); }
  const camHint = () => facing === 'user' ? '카드 QR을 화면 쪽으로 비춰 주세요. 화면에서 15~25cm쯤 떨어뜨리면 잘 읽혀요.' : '카드의 QR을 노란 네모 안에 맞춰 주세요.';
  let audio = null, sentCount = 0, resTimer = 0, resOn = false, lastSeenT = 0, retryId = '';
  /* 짧은 소리: 성공은 '띠딩', 실패는 낮은 '부-'. 아이폰은 무음 모드면 소리가 안 나요(화면 표시는 그대로) */
  function beep(ok) {
    try {
      if (!audio) return; audio.resume && audio.resume();
      const t0 = audio.currentTime, tones = ok ? [[1046, 0, .09], [1568, .1, .12]] : [[196, 0, .32]];
      tones.forEach(([f, at, d]) => { const o = audio.createOscillator(), g = audio.createGain(); o.type = ok ? 'sine' : 'square'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(ok ? 0.35 : 0.18, t0 + at + .01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + d);
        o.connect(g).connect(audio.destination); o.start(t0 + at); o.stop(t0 + at + d + .02); });
    } catch (e) { }
  }
  /* 읽힌 순간 휴대폰 화면 전체를 결과 화면으로 덮어요(그동안은 아무것도 안 보냄) → 잠시 뒤 카메라로 돌아옴.
     kind: 'send'(읽음·보내는 중) / 'ok'(보냄, 초록) / 'err'(실패, 빨강) / null(카메라로) */
  const ICO = {
    ok: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 25l9 9 19-20"/></svg>',
    err: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" aria-hidden="true"><path d="M14 14l20 20M34 14L14 34"/></svg>',
    send: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" aria-hidden="true"><path d="M24 6a18 18 0 1 1-18 18"/></svg>'
  };
  const RES_MS = { ok: 1800, err: 4000 };
  function showRes(kind, big, small, sub) {
    const d = $('#scanDlg'); let r = d.querySelector('.scanfull');
    if (!r) {
      r = document.createElement('div'); r.className = 'scanfull'; r.hidden = true; r.setAttribute('role', 'status'); r.setAttribute('aria-live', 'assertive');
      r.innerHTML = '<div class="sfin"><i class="sfic"></i><strong></strong><span class="sfto"></span><small class="sfsub"></small><button type="button" class="btn sfre hide">다시 보내기</button><em class="sfbar"><b></b></em></div>';
      r.addEventListener('click', e => { if (e.target.closest('.sfre')) return; if (resOn && !r.classList.contains('s-send')) showRes(null); });
      r.querySelector('.sfre').onclick = () => { const id = retryId; showRes(null); if (id) sendScanned(id); };
      d.appendChild(r);
    }
    clearTimeout(resTimer);
    if (!kind) { r.hidden = true; resOn = false; return; }
    resOn = true; r.hidden = false; r.className = 'scanfull s-' + kind;
    r.querySelector('.sfic').innerHTML = ICO[kind]; r.querySelector('strong').textContent = big;
    r.querySelector('.sfto').textContent = small; r.querySelector('.sfsub').textContent = sub || '';
    r.querySelector('.sfre').classList.toggle('hide', kind !== 'err');
    const bar = r.querySelector('.sfbar b'); bar.style.animation = 'none'; void bar.offsetWidth;
    if (RES_MS[kind]) { bar.style.animation = `sfbar ${RES_MS[kind]}ms linear forwards`; resTimer = setTimeout(() => showRes(null), RES_MS[kind]); }
  }
  async function sendScanned(id) {
    lastId = id; lastSeenT = Date.now(); retryId = '';
    if (navigator.vibrate) navigator.vibrate(60);
    showRes('send', id + '번', '읽었어요 · 보내는 중…');
    const m = await scanCb(id);
    const ok = m && typeof m === 'object' ? !!m.ok : true, text = m && typeof m === 'object' ? m.text : (m || '');
    if (ok) sentCount++; else retryId = id;
    beep(ok); if (navigator.vibrate) navigator.vibrate(ok ? [40, 60, 40] : 300);
    showRes(ok ? 'ok' : 'err', id + '번', ok ? text : '못 보냈어요', ok ? `지금까지 ${sentCount}장 · 잠시 뒤 카메라로 돌아가요` : text);
    $('#scanMsg').textContent = ok ? `지금까지 ${sentCount}장 보냈어요. 다음 카드를 비춰 주세요.` : '다시 보내려면 빨간 화면의 "다시 보내기"를 누르세요.';
  }
  /* keep: true 이면 카메라를 닫지 않고 계속 찍어요 (휴대폰 스캐너용). cb 가 { ok, text } 를 돌려주면 결과 화면에 보여 줘요. */
  async function scan(cb, opts = {}) {
    scanCb = cb; keepOpen = !!opts.keep; lastId = ''; lastSeenT = 0; sentCount = 0; retryId = '';
    try { if (!audio) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audio = new AC(); } audio && audio.resume && audio.resume(); } catch (e) { audio = null; } // 버튼을 누른 순간에 소리를 켜 둬야 나중에 울려요
    const d = $('#scanDlg'); d.showModal(); showRes(null);
    $('#scanMsg').textContent = camHint();
    await startCam();
  }
  async function startCam() {
    stopCam();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e) {
      $('#scanMsg').textContent = '카메라를 열 수 없어요. 브라우저의 카메라 권한을 허용하거나 번호를 직접 입력해 주세요.';
      return;
    }
    $('#scanDlg .scan').classList.toggle('mirror', facing === 'user'); // 전면 카메라는 거울처럼 보여야 카드를 맞추기 쉬워요(인식은 원래 영상으로)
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
          const now = Date.now();
          /* 같은 카드는 카메라 앞에서 1.5초 이상 치웠다가 다시 비춰야 또 보내요(결과 화면이 떠 있는 동안에도 계속 지켜봄) */
          if (id === lastId && now - lastSeenT < 1500) lastSeenT = now;
          else if (!resOn) await sendScanned(id);
        } else if (id) { const f = scanCb; beep(true); closeScan(); if (navigator.vibrate) navigator.vibrate(60); f && f(id); }
      } catch (e) { }
      busy = false;
    };
    tick();
  }
  function stopCam() { cancelAnimationFrame(raf); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }
  function closeScan() { stopCam(); showRes(null); const d = $('#scanDlg'); if (d.open) d.close(); }

  /* ---------- 화면 안내 ---------- */
  function msg(el, kind, text) { if (!el.hasAttribute('aria-live')) el.setAttribute('aria-live', 'polite'); el.innerHTML = text ? `<p class="${kind === 'ok' ? 'okbox' : kind === 'err' ? 'err' : 'muted'}">${kind === 'wait' ? '<span class="spinner"></span>' : ''}${esc(text)}</p>` : ''; }
  const fmtTime = t => t ? new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
  /* ---------- 이해를 돕는 안내 조각 ----------
     flow: 진행 막대 (cur = 지금 단계, 0부터 / label 을 주면 단계 이름 대신 표시)
     todo: 한 줄 안내 (html: 미리 정해 둔 글만 넣어요)
     howto: 시작 화면의 게임 방법 ['한 줄 설명', …]
     coins: 카지노 칩 모양 베팅 버튼 */
  const flow = (steps, cur, label) => `<div class="flow"><ol aria-hidden="true">${steps.map((t, i) => `<li class="${i <= cur ? 'on' : ''}"></li>`).join('')}</ol><span><span class="sr">${steps.length}단계 중 ${cur + 1}단계: </span>${esc(label || steps[cur])}</span></div>`;
  const todo = html => `<p class="todo">${html}</p>`;
  const howto = items => `<ol class="howto">${items.map(t => `<li>${esc(t)}</li>`).join('')}</ol>`;
  /* 결과 화면의 설명 카드: 한 장에 개념 하나, 이전·다음으로 넘김 (스크롤 없이 진행자가 설명)
     pages: [{ h: '제목', html: '<p>…</p>' }] (html은 미리 정해 둔 글만) */
  const explainer = (pages, label = '왜 그럴까요?') => `<section class="xpl" data-i="0" aria-label="${esc(label)}">
    <header><span class="xk">${esc(label)}</span><span class="xc" aria-live="polite">1 / ${pages.length}</span></header>
    <div class="xpages">${pages.map((p, i) => `<article class="xp${i ? '' : ' on'}"${i ? ' aria-hidden="true"' : ''}><h3>${esc(p.h)}</h3>${p.html}</article>`).join('')}</div>
    ${pages.length > 1 ? `<footer><button type="button" class="btn ghost sm" data-xp="-1" disabled>이전</button><ol class="xdots" aria-hidden="true">${pages.map((p, i) => `<li${i ? '' : ' class="on"'}></li>`).join('')}</ol><button type="button" class="btn sm" data-xp="1">다음</button></footer>` : ''}
  </section>`;
  function stepExplainer(x, d) {
    const pages = x.querySelectorAll('.xp'), n = pages.length;
    const i = (+x.dataset.i + d + n) % n; x.dataset.i = i;
    pages.forEach((p, k) => { p.classList.toggle('on', k === i); p.toggleAttribute('aria-hidden', k !== i); });
    x.querySelectorAll('.xdots li').forEach((li, k) => li.classList.toggle('on', k === i));
    x.querySelector('.xc').textContent = `${i + 1} / ${n}`;
    x.querySelector('[data-xp="-1"]').disabled = i === 0;
    x.querySelector('[data-xp="1"]').textContent = i === n - 1 ? '처음으로' : '다음';
  }
  /* 결과 요약 한 줄: [['건 돈','30,000원'], ['손익','+5,000원','okc']] */
  /* 남은 횟수 표시: 칸 그림(지난 판·이번 판·남은 판) + "2번째 판 · 2번 남음". left = 이번 판을 시작하기 전 남은 횟수 */
  function playsTag(booth, left) {
    const lim = state.limits[booth] || 1;
    if (lim <= 1 || left == null) return '';
    const cur = Math.min(lim, Math.max(1, lim - left + 1)), after = lim - cur;
    const rest = after ? `${after}번 남음` : '마지막 판';
    return `<span class="plays${after ? '' : ' last'}" role="img" aria-label="${lim}번 중 ${cur}번째 판, ${after ? `이 판 뒤 ${after}번 남음` : '마지막 판'}"><span class="pips" aria-hidden="true">${Array.from({ length: lim }, (_, i) => `<i class="${i < cur - 1 ? 'u' : i === cur - 1 ? 'c' : ''}"></i>`).join('')}</span><span class="pt" aria-hidden="true">${cur}번째 판 · <b>${rest}</b></span></span>`;
  }
  const josa = (w, a, b) => { const c = String(w).charCodeAt(String(w).length - 1) - 0xAC00; return c >= 0 && c <= 11171 && c % 28 ? a : b; }; // 받침 있으면 a(은), 없으면 b(는)
  /* 카드(QR·번호)로 찾은 참가자가 맞는지 진행자가 확인하는 화면. 맞으면 onOk, 아니면 onNo */
  function confirmWho(board, { flow: flowHtml, w, booth, left, onOk, onNo }) {
    const el = typeof board === 'string' ? $(board) : board, lim = state.limits[booth] || 1;
    el.classList.remove('typing');
    el.innerHTML = `${flowHtml}<div class="pconf">
      <p class="wholab">이 참가자가 맞나요?</p>
      <div class="whocard"><span class="whoid">${esc(w.id)}번 카드</span><b class="whonm">${esc(w.nickname)}</b>${w.balance != null ? `<span class="whobal">지갑 <b>${won(w.balance)}원</b></span>` : ''}</div>
      <div class="whoplays">${lim > 1 ? playsTag(booth, left) : `<span class="muted">${esc(BOOTH_NAMES[booth] || '')}${josa(BOOTH_NAMES[booth] || '', '은', '는')} 한 사람당 한 번만 할 수 있어요.</span>`}</div>
      <div class="btns"><button class="btn primary" data-ok>맞아요, 시작</button><button class="btn ghost" data-no>아니에요</button></div>
    </div>`;
    const ok = el.querySelector('[data-ok]');
    ok.onclick = () => { ok.disabled = true; onOk(); }; el.querySelector('[data-no]').onclick = onNo; ok.focus();
  }
  /* 결과 화면 아래 버튼: 남은 횟수와 잔액이 되면 같은 참가자가 카드를 다시 찍지 않고 이어서 하는 "다시 시도" */
  const againBtns = p => `<div class="btns end again"><button class="btn primary hide" id="${p}Retry"></button><button class="btn primary" id="${p}Again" disabled>다음 참가자</button></div>`;
  function setAgain(p, { ok, left, balance, min, onRetry, onNext }) {
    const re = $('#' + p + 'Retry'), nx = $('#' + p + 'Again');
    nx.disabled = false; nx.onclick = onNext;
    if (ok && left > 0 && balance >= min) {
      re.textContent = `다시 시도 · ${left}번 남음`; re.classList.remove('hide'); nx.classList.replace('primary', 'ghost');
      re.onclick = () => { re.disabled = nx.disabled = true; onRetry(); }; re.focus();
    } else nx.focus();
  }
  const strip = items => `<dl class="strip">${items.map(([k, v, c]) => `<div><dt>${esc(k)}</dt><dd${c ? ` class="${c}"` : ''}>${esc(v)}</dd></div>`).join('')}</dl>`;
  const COIN = { 5000: ['c5', '5천'], 10000: ['c10', '1만'], 20000: ['c20', '2만'], 30000: ['c30', '3만'], 50000: ['c50', '5만'], 100000: ['c100', '10만'] };
  /* 베팅 입력: 왼쪽에 칩(걸 수 없는 금액은 회색으로 막음), 오른쪽에 금액 칸과 늘 펼쳐진 키패드 */
  const CHIPS = [5000, 10000, 20000, 30000, 50000, 100000];
  function betBox(id, { min, max, balance }) {
    const top = Math.floor((balance || 0) / 1000) * 1000;
    const extra = max >= min && !CHIPS.includes(max) ? max : 0;
    const chip = v => { const off = v < min || v > max; return `<button type="button" class="chip coin ${COIN[v] ? COIN[v][0] : 'c10'}" data-b="${v}" aria-pressed="false" aria-label="${won(v)}원${off ? ' (걸 수 없어요)' : ''}"${off ? ' disabled' : ''}>${COIN[v] ? COIN[v][1] : won(v)}<small>원</small></button>`; };
    const wallet = `<div class="wallet" data-bal="${balance || 0}"><div class="wnow"><small>지갑에 있는 돈</small><b>${won(balance || 0)}<span>원</span></b></div>
      <svg class="wsep" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>
      <div class="wafter" aria-live="polite"><small>이만큼 걸면 남는 돈</small><b data-after>금액을 골라 주세요</b></div></div>`;
    return `<div class="betbox">${wallet}<div class="chips coins" role="group" aria-label="칩으로 고르기">${CHIPS.map(chip).join('')}${extra ? `<button type="button" class="chip coin call" data-b="${extra}" aria-pressed="false" aria-label="${extra === top ? '전부' : '최대'} ${won(extra)}원">${extra === top ? '전부' : '최대'}<small>${won(extra)}</small></button>` : ''}</div>
      <div class="betin"><div class="money"><input id="${id}" inputmode="none" autocomplete="off" placeholder="직접 입력" aria-label="걸 금액"><span>원</span></div></div></div>`;
  }
  /* 칩·키패드를 금액 칸과 연결. onSet(금액)은 칩을 누르거나 숫자를 바꿀 때마다 불려요 */
  function bindBet(id, onSet) {
    const bv = $('#' + id), box = bv.closest('.betbox'), chips = box.querySelectorAll('.chip');
    const wal = box.querySelector('.wallet'), bal = +(wal && wal.dataset.bal || 0), after = wal && wal.querySelector('[data-after]');
    const paintAfter = v => {
      if (!after) return; const w = after.parentNode;
      w.classList.toggle('bad', v > bal); w.classList.toggle('empty', !v);
      after.innerHTML = !v ? '금액을 골라 주세요' : v > bal ? '지갑 돈보다 많아요' : `${won(bal - v)}<span>원</span>`;
    };
    const set = v => { chips.forEach(c => c.setAttribute('aria-pressed', +c.dataset.b === v)); paintAfter(v); onSet(v); };
    chips.forEach(c => c.onclick = () => { if (c.disabled) return; bv.value = won(+c.dataset.b); set(+c.dataset.b); });
    bv.oninput = () => { const d = digits(bv.value); bv.value = d ? won(d) : ''; set(d); };
    numpad(bv, { money: true, maxLen: 9, compact: true });
    return bv;
  }
  const coins = (values, allIn) => `<div class="chips coins">${values.map(v => `<button class="chip coin ${COIN[v] ? COIN[v][0] : 'c10'}" data-b="${v}" aria-pressed="false" aria-label="${won(v)}원">${COIN[v] ? COIN[v][1] : won(v)}<small>원</small></button>`).join('')}${allIn ? `<button class="chip coin call" data-b="${allIn}" aria-pressed="false" aria-label="전부 ${won(allIn)}원">전부<small>${won(allIn)}</small></button>` : ''}</div>`;
  const BOOTH_NAMES = { anchor: '앵커 게임', stock: '배율 주식', blackjack: '블랙잭', roulette: '룰렛', timer: '경제사 타이머', invest: '모의투자', entry: '입구', exit: '정산', admin: '관리자' };

  /* 화면 고정: 탭을 숨기고 지정한 화면만 보여 줘요. 바꾸려면 PIN 필요 */
  const lockView = () => store.get('fest_lock', '');
  function applyLock() {
    const v = lockView();
    document.body.classList.toggle('locked', !!v);
    const p = $('#lockPill'); p.classList.toggle('hide', !v);
    if (v) { p.textContent = (STATION_NAMES[v] || { hall: '명예의 전당', reveal: '결과 발표' }[v] || v) + ' 화면 고정'; if (location.hash.slice(1) !== v) location.hash = '#' + v; }
    $('#openSet') && $('#openSet').classList.toggle('lockhide', !!v);
  }
  /* 패드 크기에 맞춰 화면 전체 크기 조정
     11인치 아이패드(가로 1180×820, 세로 820×1180)에서 1배, 13인치는 가로 약 1.24배·세로 약 1.16배.
     레이아웃은 그대로 두고 글자·버튼·칩을 같은 비율로 키워요. 더 작은 화면은 줄이지 않아요.
     명예의 전당·결과 발표 화면은 원래 화면 크기에 맞춰 그려지므로 제외해요. */
  /* 사파리는 스크롤할 때 주소창이 접혔다 펴지며 높이만 바뀌어요. 그때마다 다시 계산하면 화면 전체가 흔들리므로,
     폭이 바뀔 때(패드를 돌리거나 화면 분할)와 화면 전환 때만 다시 계산해요. */
  let fitW = 0;
  function fit(force) {
    const w = innerWidth, h = innerHeight;
    if (force !== true && w === fitW) return;
    fitW = w;
    let s = w >= h ? Math.min(w / 1100, h / 820) : Math.min(w / 820, h / 1180);
    s = Math.max(1, Math.min(1.5, s));
    if (document.body.classList.contains('hallmode')) s = 1;
    document.documentElement.style.zoom = s > 1.01 ? s.toFixed(3) : '';
  }
  function init() {
    fit(true);
    document.addEventListener('click', e => { const b = e.target.closest('[data-xp]'); if (b) stepExplainer(b.closest('.xpl'), +b.dataset.xp); });
    addEventListener('resize', fit);
    $('#pinBtn').onclick = () => askPin();
    $('#pinOk').onclick = submitPin;
    $('#pinIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitPin(); } });
    $('#pinOut').onclick = () => { clearPin(); $('#pinMsg').innerHTML = '<p class="muted">이 기기의 PIN을 지웠어요.</p>'; };
    $('#padNo').value = padNo(); $('#lockView').value = store.get('fest_lock', '');
    document.querySelectorAll('.unlockbtn').forEach(b => b.onclick = () => askPin());
    /* 화면 꺼짐 방지: 첫 터치 때 켜고, 다른 앱에 다녀오면 다시 켜요 */
    let wl = null;
    const wake = async () => { try { if ('wakeLock' in navigator && !wl && document.visibilityState === 'visible') { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); } } catch (e) { } };
    /* 패드에서 두 손가락 확대·축소 막기. 크롬·삼성 인터넷은 viewport 설정과 touch-action(pan-x pan-y)으로 막히고,
       아이패드 사파리는 그 설정을 무시해서 사파리 전용 gesture 이벤트와 두 손가락 움직임을 직접 막아요.
       (두 번 탭 확대는 touch-action 으로 막힘. 학생 개인 화면 me.html 은 확대할 수 있게 그대로 둠) */
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
    document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (typeof e.scale === 'number' && e.scale !== 1)) e.preventDefault(); }, { passive: false });
    addEventListener('pointerdown', wake, { passive: true });
    /* '이 패드 화면 고정'을 켠 패드는 첫 터치 때 브라우저 전체 화면으로(주소창·상단바 숨김).
       홈 화면에 추가해서 앱처럼 연 경우는 이미 전체 화면이라 건드리지 않아요. */
    const inApp = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true;
    const goFull = () => {
      if (!lockView() || inApp() || document.fullscreenElement || document.webkitFullscreenElement) return;
      const el = document.documentElement, f = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!f) return;
      try { const r = f.call(el, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => { }); } catch (e) { }
    };
    addEventListener('click', goFull, { passive: true });
    addEventListener('touchend', goFull, { passive: true });
    document.addEventListener('visibilitychange', wake);
    $('#pinClose').onclick = () => { $('#pinDlg').close(); const w = pinWaiters; pinWaiters = []; w.forEach(f => f(false)); };
    $('#scanClose').onclick = closeScan;
    $('#scanDlg').addEventListener('close', stopCam);
    $('#scanFlip').onclick = () => { setFacing(facing === 'environment' ? 'user' : 'environment'); if (!resOn) $('#scanMsg').textContent = camHint(); startCam(); if (F.views.phone && F.views.phone.paintCam) F.views.phone.paintCam(); };
    paintPin();
  }

  return { fit, explainer, strip, againBtns, setAgain, playsTag, confirmWho, betBox, bindBet, getFacing, setFacing, $, esc, won, digits, sign, store, api, rawApi, ping, askPin, getPin, state, isMock, cardInput, scan, msg, fmtTime, BOOTH_NAMES, STATION_NAMES, stationLabel, padNo, playsLeft, numpad, lockView, applyLock, mockParam, cleanId, flow, todo, howto, coins, init, views: {} };
})();
