/* LDS §24 — 상태 UI + 진입 모션 (v5.6, 의존성 없음)
 *
 *   <link rel="stylesheet" href="https://pyw31337.github.io/lets/css/lds-motion.css?v=5.6.0">
 *   <script src="https://pyw31337.github.io/lets/js/lds-states.js?v=5.6.0" defer></script>
 *
 * API (모두 선택. 이 파일이 없어도 서비스는 동작해야 하므로 호출 쪽은 window.LdsStates && … 로 쓴다)
 *   LdsStates.skeleton(el, {rows:3})                 로딩 자리 잡기
 *   LdsStates.empty(el, {title, why, actions})       결과 없음
 *   LdsStates.error(el, {title, why, retry})         불러오기 실패. retry 는 함수(다시 시도 버튼)
 *   LdsStates.stale(el, {updatedAt, cadenceHours, label})  갱신 지연 배너. cadenceHours×1.5 를 넘기면 보인다
 *   LdsStates.offline()                              오프라인/복구 배너(자동 감시 시작, 한 번만)
 *   LdsStates.reveal(root)                           [data-reveal] 진입 모션 다시 훑기
 * 사용자·데이터 문자열은 전부 textContent 로만 넣는다(innerHTML 금지).
 */
(function () {
  'use strict';
  if (window.LdsStates) return;

  var doc = document;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function h(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  /* ── 로딩 자리 잡기 ── */
  function skeleton(el, o) {
    if (!el) return;
    o = o || {};
    clear(el);
    el.setAttribute('aria-busy', 'true');
    var t = h('span', 'lds-skel lds-skel--title'); t.setAttribute('aria-hidden', 'true'); el.appendChild(t);
    for (var i = 0; i < (o.rows || 3); i++) {
      var l = h('span', 'lds-skel lds-skel--line'); l.setAttribute('aria-hidden', 'true'); el.appendChild(l);
    }
    var sr = h('span', null, '불러오는 중'); sr.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
    el.appendChild(sr);
  }

  /* ── 상태 블록: 무엇이 / 왜 / 다음 행동 ── */
  function block(el, kind, o) {
    if (!el) return;
    o = o || {};
    clear(el);
    el.removeAttribute('aria-busy');
    var box = h('div', 'lds-state lds-state--' + kind);
    if (kind === 'error') box.setAttribute('role', 'alert');
    var dot = h('i', 'lds-state__dot'); dot.setAttribute('aria-hidden', 'true');
    box.appendChild(dot);
    box.appendChild(h('b', 'lds-state__title', o.title || ''));
    if (o.why) box.appendChild(h('span', 'lds-state__why', o.why));
    var acts = h('div', 'lds-state__actions');
    (o.actions || []).forEach(function (a) {
      var b = h(a.href ? 'a' : 'button', 'lds-state__btn' + (a.ghost ? ' lds-state__btn--ghost' : ''), a.label);
      if (a.href) { b.href = a.href; b.style.display = 'inline-flex'; b.style.alignItems = 'center'; b.style.textDecoration = 'none'; }
      else { b.type = 'button'; if (a.onClick) b.addEventListener('click', a.onClick); }
      acts.appendChild(b);
    });
    if (acts.firstChild) box.appendChild(acts);
    el.appendChild(box);
    return box;
  }
  function empty(el, o) { return block(el, 'empty', o); }

  function error(el, o) {
    o = o || {};
    var off = navigator.onLine === false;
    var actions = (o.actions || []).slice();
    if (typeof o.retry === 'function') {
      actions.unshift({
        label: '다시 시도',
        onClick: function (ev) {
          var b = ev.currentTarget; b.disabled = true; b.textContent = '불러오는 중…';
          Promise.resolve().then(o.retry).catch(function () {
            b.disabled = false; b.textContent = '다시 시도';
          });
        }
      });
    }
    return block(el, off ? 'offline' : 'error', {
      title: o.title || (off ? '인터넷에 연결되어 있지 않습니다' : '불러오지 못했습니다'),
      why: o.why || (off ? '연결을 확인하면 자동으로 다시 불러옵니다.' : '일시적인 문제일 수 있습니다. 잠시 후 다시 시도해 주세요.'),
      actions: actions
    });
  }

  /* ── 갱신 지연 배너: "정상으로 보이지만 사실은 며칠째 멈춘" 상태를 알린다 ── */
  function ago(ms) {
    var m = Math.floor(ms / 60000);
    if (m < 60) return Math.max(m, 1) + '분 전';
    var hr = Math.floor(m / 60);
    if (hr < 48) return hr + '시간 전';
    return Math.floor(hr / 24) + '일 전';
  }
  function stale(el, o) {
    o = o || {};
    var t = o.updatedAt ? new Date(o.updatedAt).getTime() : NaN;
    if (!el || isNaN(t)) return false;
    var cadence = (o.cadenceHours || 36) * 3600000;
    var age = Date.now() - t;
    var old = age > cadence * 1.5;
    var prev = el.querySelector(':scope > .lds-banner--stale');
    if (prev) prev.remove();
    if (!old) return false;
    var bar = h('div', 'lds-banner lds-banner--stale');
    bar.setAttribute('role', 'status');
    var d = h('i', 'lds-banner__dot'); d.setAttribute('aria-hidden', 'true');
    bar.appendChild(d);
    bar.appendChild(h('span', null, (o.label || '데이터') + ' 갱신이 ' + ago(age) + '에서 멈춰 있습니다. 보이는 내용이 최신이 아닐 수 있습니다.'));
    el.insertBefore(bar, el.firstChild);
    return true;
  }

  /* ── 오프라인 감시 ── */
  var offBar = null, offOn = false;
  function offline() {
    if (offOn) return; offOn = true;
    function paint() {
      if (navigator.onLine === false) {
        if (offBar) return;
        offBar = h('div', 'lds-banner lds-banner--offline', '오프라인입니다. 저장된 내용만 보이며, 연결되면 자동으로 이어집니다.');
        offBar.setAttribute('role', 'status');
        doc.body.insertBefore(offBar, doc.body.firstChild);
      } else if (offBar) { offBar.remove(); offBar = null; }
    }
    addEventListener('online', paint); addEventListener('offline', paint); paint();
  }

  /* ── 스크롤 진입 + 숫자 카운트업 ── */
  var io = null;
  function countUp(el) {
    var raw = el.getAttribute('data-countup');
    var to = parseFloat(raw); if (isNaN(to)) return;
    var dec = (raw.split('.')[1] || '').length, t0 = performance.now(), dur = 700;
    var fmt = { minimumFractionDigits: dec, maximumFractionDigits: dec };
    // 감소된 동작: 애니메이션 없이 최종값만 바로 쓴다
    if (reduce) { el.textContent = to.toLocaleString('ko-KR', fmt); return; }
    function step(now) {
      var p = Math.min(1, (now - t0) / dur), v = to * (1 - Math.pow(1 - p, 3));
      el.textContent = v.toLocaleString('ko-KR', fmt);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function reveal(root) {
    root = root || doc;
    var items = root.querySelectorAll('[data-reveal]:not(.is-in), [data-countup]:not([data-done])');
    if (!items.length) return;
    if (reduce || !('IntersectionObserver' in window)) {
      items.forEach(function (e) {
        e.classList.add('is-in');
        if (e.hasAttribute('data-countup') && !e.hasAttribute('data-done')) { e.setAttribute('data-done', '1'); countUp(e); }
      });
      return;
    }
    io = io || new IntersectionObserver(function (ents) {
      ents.forEach(function (en) {
        if (!en.isIntersecting) return;
        var e = en.target; io.unobserve(e);
        if (e.hasAttribute('data-reveal')) e.classList.add('is-in');
        if (e.hasAttribute('data-countup')) { e.setAttribute('data-done', '1'); countUp(e); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    // 안전장치: 어떤 이유로 관찰이 안 풀려도 내용이 영영 숨겨지지 않게 한다
    setTimeout(function () {
      root.querySelectorAll('[data-reveal]:not(.is-in)').forEach(function (e) { e.classList.add('is-in'); });
    }, 5000);
    items.forEach(function (e) {
      // 첫 화면에 이미 보이는 것은 모션 없이 즉시 — 로딩 직후 깜빡임 방지
      var r = e.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0 && e.hasAttribute('data-reveal')) e.classList.add('is-in');
      io.observe(e);
    });
  }

  // 첫 화면에 이미 보이는 요소를 먼저 '보임'으로 표시한 뒤 lds-js 를 붙인다 → 보였다 사라지는 깜빡임이 없다
  function init() {
    doc.querySelectorAll('[data-reveal]').forEach(function (e) {
      var r = e.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) e.classList.add('is-in');
    });
    doc.documentElement.classList.add('lds-js');
    reveal();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();

  window.LdsStates = { skeleton: skeleton, empty: empty, error: error, stale: stale, offline: offline, reveal: reveal };
})();
