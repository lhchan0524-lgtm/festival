/* 화면 전환과 설정 창 */
(() => {
  const { $ } = F;
  const SOON = {};
  const VIEWS = ['entry', 'anchor', 'stock', 'blackjack', 'roulette', 'timer', 'invest', 'settle', 'admin', 'phone', 'hall', 'reveal'];
  F.current = null;

  function route() {
    const lock = F.lockView();
    if (lock && location.hash.slice(1) !== lock) { location.hash = '#' + lock; return; }
    const v = (location.hash || '#entry').slice(1);
    const view = VIEWS.includes(v) || SOON[v] ? v : 'entry';
    F.current = view;
    document.body.classList.toggle('hallmode', view === 'hall' || view === 'reveal');
    F.fit(true);
    $('#hall').classList.toggle('hide', view !== 'hall');
    $('#reveal').classList.toggle('hide', view !== 'reveal');
    document.querySelectorAll('#nav a').forEach(a => a.toggleAttribute('aria-current', a.dataset.v === view));
    ['entry', 'anchor', 'stock', 'blackjack', 'roulette', 'timer', 'invest', 'settle', 'admin', 'phone'].forEach(k => $('#v-' + k).classList.toggle('hide', k !== view));
    $('#v-soon').classList.toggle('hide', !SOON[view]);
    if (SOON[view]) $('#soonT').textContent = SOON[view] + ' · 준비 중';
    $('#openSet').classList.toggle('hide', !(F.views[view] && F.views[view].settings));
    $('#banner').innerHTML = '';
    const game = !!document.querySelector('#v-' + view + ' .grid.game');
    $('#drawerBtn').classList.toggle('hide', !game); setDrawer(false);
    if (F.views[view]) F.views[view].show();
  }
  /* 게임 화면의 '부스 기록'은 오른쪽 서랍으로: 게임판을 넓게 쓰기 위해 */
  function setDrawer(open) { document.body.classList.toggle('drawer', open); $('#drawerBtn').setAttribute('aria-expanded', open); $('#drawerBtn').textContent = open ? '기록 닫기' : '부스 기록'; }
  $('#drawerBtn').onclick = () => setDrawer(!document.body.classList.contains('drawer'));
  $('#scrim').onclick = () => setDrawer(false);

  /* 설정 창: 현재 화면(앵커 게임 / 최종 정산)의 설정만 보여 줌 */
  const dlg = $('#dlg');
  $('#openSet').onclick = () => {
    const v = F.views[F.current]; if (!v || !v.settings) return;
    ['anchor', 'stock', 'blackjack', 'roulette', 'timer', 'settle'].forEach(k => $('#set' + k[0].toUpperCase() + k.slice(1)).classList.toggle('hide', F.current !== k));
    v.settings.fill(false); $('#setMsg').textContent = ''; dlg.showModal();
  };
  $('#closeSet').onclick = () => dlg.close();
  $('#saveSet').onclick = () => { $('#setMsg').textContent = F.views[F.current].settings.save(); };
  $('#defSet').onclick = () => { F.views[F.current].settings.fill(true); $('#setMsg').textContent = '기본값을 불러왔어요. 저장을 눌러야 적용돼요.'; };

  F.init();
  Object.values(F.views).forEach(v => v.init && v.init());
  if (F.isMock) document.querySelector('#pinDlg .muted').textContent = '연습 모드예요. 운영자 PIN은 1234, 관리자 PIN은 0000이에요.';
  /* ?mock=1 연습 모드: 맨 위에 눈에 띄는 띠와 실제 사이트로 돌아가는 링크 */
  if (F.mockParam) {
    const bar = document.createElement('div'); bar.className = 'mockbar';
    bar.innerHTML = '<b>연습 모드</b> · 이 기기에만 저장되고 실제 기록에 남지 않아요 · PIN 운영자 1234 / 관리자 0000 <a href="./" id="mockExit">실제 사이트로</a>';
    document.body.prepend(bar);
    bar.querySelector('#mockExit').onclick = e => { e.preventDefault(); location.href = location.pathname + location.hash; };
  }
  addEventListener('hashchange', route);
  F.applyLock();
  /* 구글 시트 코드가 예전 버전으로 배포돼 있으면 맨 위에 알려 줘요 (붙여 넣기만 하고 '새 버전' 배포를 안 한 경우 포함) */
  const NEED_VER = 2;
  function checkServer(r) {
    if (F.isMock || !r || !r.ok || (r.ver || 1) >= NEED_VER) return;
    const bar = document.createElement('div'); bar.className = 'mockbar oldbar'; bar.setAttribute('role', 'alert');
    bar.innerHTML = '<b>구글 시트 코드가 예전 버전이에요</b><span>001~099번 카드를 못 찾을 수 있어요. Code.gs를 새로 붙여 넣고, 배포 관리에서 "새 버전"으로 배포해 주세요.</span>';
    document.body.prepend(bar);
  }
  F.ping().then(r => { checkServer(r); route(); });
})();
