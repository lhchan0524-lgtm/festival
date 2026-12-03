/* 화면 전환과 설정 창 */
(() => {
  const { $ } = F;
  const SOON = { stock: '배율 주식' };
  const VIEWS = ['entry', 'anchor', 'blackjack', 'invest', 'settle', 'admin', 'phone', 'hall', 'reveal'];
  F.current = null;

  function route() {
    const lock = F.lockView();
    if (lock && location.hash.slice(1) !== lock) { location.hash = '#' + lock; return; }
    const v = (location.hash || '#entry').slice(1);
    const view = VIEWS.includes(v) || SOON[v] ? v : 'entry';
    F.current = view;
    document.body.classList.toggle('hallmode', view === 'hall' || view === 'reveal');
    $('#hall').classList.toggle('hide', view !== 'hall');
    $('#reveal').classList.toggle('hide', view !== 'reveal');
    document.querySelectorAll('#nav a').forEach(a => a.toggleAttribute('aria-current', a.dataset.v === view));
    ['entry', 'anchor', 'blackjack', 'invest', 'settle', 'admin', 'phone'].forEach(k => $('#v-' + k).classList.toggle('hide', k !== view));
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
    ['anchor', 'blackjack', 'settle'].forEach(k => $('#set' + k[0].toUpperCase() + k.slice(1)).classList.toggle('hide', F.current !== k));
    v.settings.fill(false); $('#setMsg').textContent = ''; dlg.showModal();
  };
  $('#closeSet').onclick = () => dlg.close();
  $('#saveSet').onclick = () => { $('#setMsg').textContent = F.views[F.current].settings.save(); };
  $('#defSet').onclick = () => { F.views[F.current].settings.fill(true); $('#setMsg').textContent = '기본값을 불러왔어요. 저장을 눌러야 적용돼요.'; };

  F.init();
  Object.values(F.views).forEach(v => v.init && v.init());
  if (F.isMock) document.querySelector('#pinDlg .muted').textContent = '연습 모드예요. 운영자 PIN은 1234, 관리자 PIN은 0000이에요.';
  addEventListener('hashchange', route);
  F.applyLock();
  F.ping().then(route);
})();
