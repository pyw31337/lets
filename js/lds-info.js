/* LDS §21 — ⓘ 툴팁 동작 (의존성 없음)
 *
 *   <link rel="stylesheet" href="https://pyw31337.github.io/lets/css/lds-info.css">
 *   <script src="https://pyw31337.github.io/lets/js/lds-info.js" defer></script>
 *   <button type="button" class="lds-info" data-info="데이터 기준 2026-12-11 · 출처 국토교통부">i</button>
 *
 * 상시 노출 문구(기준일·출처·사용법)를 화면에서 걷어 내고 여기로 옮긴다.
 * 마우스 올림(hover)·터치·클릭·키보드(Enter/Space)로 열고, 바깥을 누르거나 Esc 로 닫는다.
 * popover 는 화면 좌표(position:fixed)로 붙여 어떤 overflow 컨테이너 안에서도 잘리지 않는다.
 */
(function () {
  'use strict';
  if (window.LdsInfo) return;

  var pop = null, anchor = null, openedAt = 0, openedByHover = false, touchAt = 0;

  function ensure() {
    if (pop) return pop;
    pop = document.createElement('div');
    pop.className = 'lds-info-pop';
    pop.setAttribute('role', 'tooltip');
    document.body.appendChild(pop);
    return pop;
  }

  function place(el) {
    var box = el.getBoundingClientRect();
    var p = ensure();
    p.style.visibility = 'hidden';
    p.classList.add('on');
    var w = p.offsetWidth, h = p.offsetHeight;
    var left = box.left + box.width / 2 - w / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - w - 12));
    // 화면 하단 고정 바(탭바·검색바)에 가리지 않게: 아래 공간이 모자라면 위로 펼친다(flip-up)
    var safeBottom = 96;   // 하단 고정 바 높이 여유
    var top = box.bottom + 8;
    if (top + h > window.innerHeight - safeBottom) {
      var above = box.top - h - 8;
      top = above >= 12 ? above : Math.max(12, window.innerHeight - safeBottom - h - 8);
    }
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(top) + 'px';
    p.style.visibility = '';
  }

  function open(el, byHover) {
    var text = el.getAttribute('data-info') || el.getAttribute('title') || '';
    if (!text) return;
    if (el.hasAttribute('title')) { el.setAttribute('data-info', text); el.removeAttribute('title'); }
    var p = ensure();
    p.innerHTML = text;
    anchor = el;
    openedAt = Date.now();
    openedByHover = !!byHover;
    el.setAttribute('aria-expanded', 'true');
    place(el);
    if (!p.classList.contains('on')) p.classList.add('on');
    place(el);
  }

  function close() {
    if (anchor) anchor.setAttribute('aria-expanded', 'false');
    anchor = null;
    if (pop) pop.classList.remove('on');
  }

  function toggle(el) {
    if (anchor === el) close();
    else { close(); open(el); }
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-info]') : null;
    if (el) {
      ev.preventDefault();
      /* 마우스 올림(또는 터치 탭의 mouseover→click 제스처)으로 방금 열린 툴팁을 같은 제스처의 click이
         곧바로 닫아 버리지 않게 — 열림(0.8초) 안의 클릭은 열린 채로 둔다. 클릭으로 연 툴팁은 다음 클릭에 닫힌다. */
      if (anchor === el && openedByHover && Date.now() - openedAt < 800) return;
      toggle(el);
      return;
    }
    if (pop && ev.target !== pop && !pop.contains(ev.target)) close();
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { close(); return; }
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target && ev.target.closest && ev.target.closest('[data-info]')) {
      ev.preventDefault();
      toggle(ev.target.closest('[data-info]'));
    }
  });

  document.addEventListener('mouseover', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-info]') : null;
    if (el && ev.pointerType !== 'touch') { if (anchor !== el) { close(); open(el, true); } }
  });

  /* 터치 탭 뒤 브라우저가 만들어 내는 mouseout 이 곧바로 닫지 않게, 탭 직후 1.2초는 무시한다. */
  document.addEventListener('touchstart', function () { touchAt = Date.now(); }, { capture: true, passive: true });

  document.addEventListener('mouseout', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-info]') : null;
    if (!el || anchor !== el || pop.contains(ev.relatedTarget)) return;
    if (Date.now() - touchAt < 1200) return;
    close();
  });

  window.addEventListener('scroll', close, { passive: true });
  window.addEventListener('resize', close);

  window.LdsInfo = { open: open, close: close };
})();
