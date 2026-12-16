/* LDS §26 — 가로 스크롤 줄: 스크롤바 숨김 + 마우스·터치 끌기 + 관성 + 양 끝 탄성 (의존성 없음)
 *
 * 자동: 가로로 넘치는 flex/grid 줄(overflow-x:auto|scroll)을 찾아 붙는다. 표·본문 블록은 건드리지 않는다.
 * 수동: data-lds-hscroll 을 붙이면 무조건 적용, data-lds-hscroll="off" 면 제외.
 * 접근성: 키보드·휠·터치패드 가로 스크롤은 그대로(브라우저 기본). 끌기는 포인터(마우스·터치·펜)만 처리한다.
 */
(function () {
  'use strict';
  if (window.LdsHScroll) return;
  var DRAG_MIN = 5;                      // px — 이만큼 움직여야 끌기로 본다(클릭 보호)
  var FRICTION = 0.0030;                 // 관성 마찰(ms 당)
  var K = 0.0014, D = 0.075;             // 끝에서 되돌아오는 스프링(거의 임계 감쇠)
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function maxOf(el) { return Math.max(0, el.scrollWidth - el.clientWidth); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  /* 끝을 넘어 끌수록 저항이 커지는 고무줄(iOS 와 같은 곡선) */
  function rubber(over, w) { var c = 0.55; return w * (1 - 1 / (Math.abs(over) * c / w + 1)) * (over < 0 ? -1 : 1); }

  function attach(el) {
    if (el.__ldsHs) return;
    el.__ldsHs = 1;
    el.classList.add('lds-hs');
    var st = { id: null, x0: 0, p0: 0, p: 0, drag: false, moved: false, hist: [], raf: 0, t: 0, v: 0 };

    function render(p) {
      var m = maxOf(el), c = clamp(p, 0, m), over = p - c;
      el.scrollLeft = c;
      el.style.setProperty('--hs-o', reduce || !over ? '0px' : (-rubber(over, el.clientWidth || 300)).toFixed(1) + 'px');
    }
    function cur() { return el.scrollLeft; }
    function stop() { if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0; }

    function tick(now) {
      var dt = Math.min(32, now - st.t || 16); st.t = now;
      var m = maxOf(el), c = clamp(st.p, 0, m), over = st.p - c;
      if (over) { st.v += (-over * K - st.v * D) * dt; }           // 끝 밖: 스프링으로 복귀
      else { st.v *= Math.exp(-FRICTION * dt); }                    // 안: 마찰로 감속
      st.p += st.v * dt;
      if (!over && (st.p < 0 || st.p > m) && Math.abs(st.v) > 0.05) { /* 관성으로 끝을 넘으면 스프링이 이어받는다 */ }
      render(st.p);
      var o2 = st.p - clamp(st.p, 0, m);
      if (Math.abs(st.v) < 0.012 && Math.abs(o2) < 0.4) { st.p = clamp(st.p, 0, m); render(st.p); st.raf = 0; return; }
      st.raf = requestAnimationFrame(tick);
    }

    el.addEventListener('pointerdown', function (e) {
      if (e.button > 0 || (e.pointerType === 'mouse' && e.buttons !== 1)) return;
      if (maxOf(el) < 2) return;
      if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"],[data-lds-hscroll-ignore]')) return;
      stop();
      st.id = e.pointerId; st.x0 = e.clientX; st.p0 = st.p = cur(); st.drag = false; st.moved = false; st.v = 0;
      st.hist = [[performance.now(), e.clientX]];
    });
    el.addEventListener('pointermove', function (e) {
      if (st.id !== e.pointerId) return;
      var dx = e.clientX - st.x0;
      if (!st.drag) {
        if (Math.abs(dx) < DRAG_MIN) return;
        st.drag = true; st.moved = true;
        el.classList.add('lds-hs-drag');
        try { el.setPointerCapture(e.pointerId); } catch (_) { /* 이미 해제됨 */ }
      }
      st.p = st.p0 - dx;
      render(st.p);
      var t = performance.now(); st.hist.push([t, e.clientX]);
      while (st.hist.length > 2 && t - st.hist[0][0] > 100) st.hist.shift();
      e.preventDefault();
    });
    function up(e) {
      if (st.id !== e.pointerId) return;
      st.id = null;
      el.classList.remove('lds-hs-drag');
      if (!st.drag) return;
      st.drag = false;
      var h = st.hist, a = h[0], b = h[h.length - 1], dt = Math.max(1, b[0] - a[0]);
      st.v = -(b[1] - a[1]) / dt;                     // px/ms, 손가락과 반대 방향이 스크롤 증가
      if (Math.abs(st.v) > 2.2) st.v = 2.2 * Math.sign(st.v);
      st.t = performance.now(); st.raf = requestAnimationFrame(tick);
    }
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    /* 끌고 난 뒤 손을 뗄 때 생기는 클릭(링크 이동)은 한 번 막는다 */
    el.addEventListener('click', function (e) { if (st.moved) { e.preventDefault(); e.stopPropagation(); st.moved = false; } }, true);
    el.addEventListener('dragstart', function (e) { e.preventDefault(); });
    /* 휠·키보드·스크롤바 등 다른 경로로 위치가 바뀌면 끌기 기준을 맞춘다 */
    el.addEventListener('scroll', function () { if (!st.drag && !st.raf) st.p = el.scrollLeft; }, { passive: true });
  }

  var FLOW = /^(flex|inline-flex|grid|inline-grid)$/;
  function candidate(el) {
    if (el.__ldsHs) return false;
    var f = el.getAttribute('data-lds-hscroll');
    if (f === 'off') return false;
    if (f !== null) return true;
    if (el === document.body || el === document.documentElement) return false;
    if (el.scrollWidth <= el.clientWidth + 2) return false;
    var cs = getComputedStyle(el);
    if (!/^(auto|scroll)$/.test(cs.overflowX) || !FLOW.test(cs.display)) return false;
    if (cs.display.indexOf('flex') >= 0 && /column/.test(cs.flexDirection)) return false;
    if (cs.display.indexOf('grid') >= 0 && !(/column/.test(cs.gridAutoFlow) || el.scrollWidth > el.clientWidth + 2)) return false;
    return true;
  }

  var timer = 0;
  function scan(root) {
    var all = (root || document).querySelectorAll('*');
    for (var i = 0; i < all.length; i++) { if (candidate(all[i])) attach(all[i]); }
  }
  function later() { clearTimeout(timer); timer = setTimeout(function () { scan(); }, 350); }

  function start() {
    scan();
    try { new MutationObserver(later).observe(document.body, { childList: true, subtree: true }); } catch (_) { /* 구형 */ }
    window.addEventListener('resize', later);
    window.addEventListener('load', later);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
  }
  window.LdsHScroll = { attach: attach, scan: scan };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
