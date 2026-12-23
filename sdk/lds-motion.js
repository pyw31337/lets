/* LDS §32 — 마이크로인터랙션 10원칙 공용 SDK (LDS v5.9.0 · 2026-12-20 · 의존성 없음)
 *
 *   docs/DESIGN_SYSTEM.md §32 정본. 스타일은 sdk/lds-common.css 의 §32 블록에 있다.
 *   sdk/lets-auth.js 가 이 파일을 모든 서비스에 자동으로 싣는다(서비스 HTML 수정 불필요).
 *   서비스는 데이터 속성만 붙이거나 window.LDSMotion.* 를 직접 부른다.
 *
 * API
 *   LDSMotion.heartBurst(anchor, {target, size, color, shape}) 32-1 하트·별 터뜨리기 (auto: [data-lds-heart], [data-lds-burst])
 *     모양은 버튼 아이콘과 같게: 별 버튼은 data-lds-burst-shape="star" (직접 호출도 이 속성을 읽는다)
 *   LDSMotion.expandInPlace(source, updateFn, {target})       32-2 그 자리에서 펼치기 (FLIP · View Transition 대체)
 *   LDSMotion.flip = expandInPlace                             별칭
 *   LDSMotion.scrim(on, el?)                                  32-3 뒤를 어둡게 (자동: LdsControls 시트·다이얼로그의 .lds-bd)
 *   LDSMotion.shake(el, {invalid})                            32-4 흔들어 알리기 (auto: invalid 이벤트)
 *   LDSMotion.rollNumber(el, to, {decimals, format, prefix, suffix})  32-5 숫자 굴리기 (auto: [data-lds-roll])
 *   LDSMotion.skeleton(el, {rows, title, avatar, block})      32-6 뼈대 먼저 보이기 (.lds-skeleton)
 *   LDSMotion.bindPull(el, {onRefresh, threshold})            32-7 당기면 늘어나기 (auto: [data-lds-pull])
 *   LDSMotion.setButtonLoading(btn, on)                       32-8 버튼 안 로딩 (.lds-btn-loading + .lds-spinner)
 *   LDSMotion.setButtonDone(btn, {resetAfter}) / .reset(btn)  32-9 체크로 끝내기 (.lds-btn-done)
 *   LDSMotion.blurImages(root?)                               32-10 흐림에서 선명하게 (auto: img[data-lds-blur], img.lds-img-blur)
 *   LDSMotion.refresh(root?)                                  dynamically added nodes enhance again
 *   LDSMotion.reducedMotion                                    현재 prefers-reduced-motion 상태
 *
 * 접근성: prefers-reduced-motion: reduce 에서는 움직임을 끄고 최종 상태만 보여 준다.
 */
(function () {
  'use strict';
  if (window.LDSMotion) return;

  var doc = document;
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduce = !!(mq && mq.matches);
  if (mq) {
    var onMq = function (e) { reduce = !!e.matches; };
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  }

  function isReduce() { return reduce; }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }

  /* ────────────────────────────────────────────────────────────── 32-4 흔들어 알리기 */
  function shake(el, opts) {
    if (!el || !el.classList) return null;
    opts = opts || {};
    if (opts.invalid !== false && el.matches && el.matches('input, select, textarea')) {
      el.setAttribute('aria-invalid', 'true');
    }
    el.classList.remove('lds-shake');
    if (reduce) return el;
    void el.offsetWidth; /* 애니메이션 재시작 */
    el.classList.add('lds-shake');
    var cleaned = false;
    var clean = function () {
      if (cleaned) return; cleaned = true;
      el.classList.remove('lds-shake');
      el.removeEventListener('animationend', clean);
    };
    el.addEventListener('animationend', clean);
    /* animationend 가 오지 않는 환경(백그라운드 탭 등)의 안전장치 */
    setTimeout(clean, 700);
    return el;
  }

  /* ────────────────────────────────────────────────────────────── 32-1 하트 터뜨리기 */
  var HEART_D = 'M12 20.6s-7.4-4.5-9.6-9.7C1 7.6 3.5 4.4 7 4.4c2 0 3.6 1.1 5 2.8 1.4-1.7 3-2.8 5-2.8 3.5 0 6 3.2 4.6 6.5-2.2 5.2-9.6 9.7-9.6 9.7z';
  var STAR_D = 'M12 2.2l3 6.3 6.9.9-5.1 4.8 1.3 6.9L12 17.7l-6.1 3.4 1.3-6.9L2.1 9.4l6.9-.9z';
  function burstSvg(shape) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="' + (shape === 'star' ? STAR_D : HEART_D) + '"/></svg>';
  }
  function heartBurst(anchor, opts) {
    opts = opts || {};
    var target = anchor;
    if (opts.target) {
      target = typeof opts.target === 'string' ? (doc.querySelector(opts.target) || anchor) : opts.target;
    }
    if (!target || !target.getBoundingClientRect) return null;
    var r = target.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    if (reduce) return null;
    var cx = opts.x != null ? opts.x : r.left + r.width / 2;
    var cy = opts.y != null ? opts.y : r.top + r.height / 2;
    /* 화면 가장자리에서 눌러도 하트·입자가 브라우저 밖으로 나가지 않게 중심을 안쪽으로 보정 */
    var hbHalf = num(opts.size, 96) / 2 + 28, vwid = doc.documentElement.clientWidth || 320, vhei = (doc.defaultView && doc.defaultView.innerHeight) || 600;
    cx = Math.max(hbHalf, Math.min(vwid - hbHalf, cx));
    cy = Math.max(hbHalf, Math.min(vhei - hbHalf, cy));
    /* 터지는 모양은 버튼 아이콘과 같아야 한다 — 별 버튼에서 하트가 나오지 않게 */
    var shape = (opts.shape || (anchor.getAttribute && anchor.getAttribute('data-lds-burst-shape'))) === 'star' ? 'star' : 'heart';
    var box = doc.createElement('div');
    box.className = 'lds-heart-burst' + (shape === 'star' ? ' lds-heart-burst--star' : '');
    box.setAttribute('aria-hidden', 'true');
    if (opts.size) box.style.setProperty('--lds-hb-size', num(opts.size, 96) + 'px');
    if (opts.color) box.style.color = opts.color;
    box.style.left = cx + 'px';
    box.style.top = cy + 'px';
    var main = doc.createElement('div');
    main.className = 'lds-heart-burst__main';
    main.innerHTML = burstSvg(shape);
    box.appendChild(main);
    for (var i = 0; i < 6; i++) {
      var p = doc.createElement('span');
      p.className = 'lds-heart-burst__p';
      var angle = (-156 + i * 62) * Math.PI / 180;
      var dist = 44 + (i % 2) * 16;
      var sz = 11 + (i % 3) * 3;
      p.style.width = sz + 'px'; p.style.height = sz + 'px';
      p.style.setProperty('--lds-hb-x', (Math.cos(angle) * dist).toFixed(1) + 'px');
      p.style.setProperty('--lds-hb-y', (Math.sin(angle) * dist - 16).toFixed(1) + 'px');
      p.style.setProperty('--lds-hb-r', (((i % 3) - 1) * 22) + 'deg');
      p.innerHTML = burstSvg(shape);
      box.appendChild(p);
    }
    (doc.body || doc.documentElement).appendChild(box);
    void box.offsetWidth;
    box.classList.add('is-bursting');
    setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 760);
    return box;
  }

  /* ────────────────────────────────────────────────────────────── 32-2 그 자리에서 펼치기 (FLIP) */
  function expandInPlace(source, updateFn, opts) {
    opts = opts || {};
    if (typeof updateFn !== 'function') return Promise.resolve();
    if (reduce || !source || !source.getBoundingClientRect) {
      return Promise.resolve().then(updateFn);
    }
    var first = source.getBoundingClientRect();
    return Promise.resolve()
      .then(updateFn)
      .then(function (value) {
        var target = opts.target || value || source;
        if (typeof target === 'string') target = doc.querySelector(target);
        if (!target || !target.getBoundingClientRect || typeof target.animate !== 'function') return value;
        var last = target.getBoundingClientRect();
        if (!last.width || !last.height) return value;
        var dx = first.left - last.left, dy = first.top - last.top;
        var sx = first.width / last.width, sy = first.height / last.height;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return value;
        target.classList.add('lds-flip-anim');
        var anim = target.animate([
          { transformOrigin: 'top left', transform: 'translate(' + dx.toFixed(2) + 'px,' + dy.toFixed(2) + 'px) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ')', opacity: 0.85 },
          { transformOrigin: 'top left', transform: 'none', opacity: 1 }
        ], { duration: num(opts.duration, 280), easing: 'cubic-bezier(0, 0, 0, 1)' });
        var clean = function () { target.classList.remove('lds-flip-anim'); };
        if (anim && anim.finished && anim.finished.then) anim.finished.then(clean, clean);
        else setTimeout(clean, 320);
        return value;
      });
  }

  /* ────────────────────────────────────────────────────────────── 32-3 뒤를 어둡게 */
  function scrim(on, el) {
    var node = el || doc.querySelector('.lds-scrim');
    if (!node) {
      if (!on) return null;
      node = doc.createElement('div');
      node.className = 'lds-scrim';
      node.setAttribute('aria-hidden', 'true');
      (doc.body || doc.documentElement).appendChild(node);
    }
    if (on) {
      node.hidden = false;
      requestAnimationFrame(function () { node.classList.add('is-in'); node.setAttribute('data-open', 'true'); });
    } else {
      node.classList.remove('is-in');
      node.removeAttribute('data-open');
      setTimeout(function () { if (!node.classList.contains('is-in')) node.hidden = true; }, 200);
    }
    return node;
  }

  /* ────────────────────────────────────────────────────────────── 32-5 숫자 굴리기 */
  function parseNum(text) {
    var s = String(text == null ? '' : text);
    var m = s.match(/-?\d[\d,]*(?:\.\d+)?/);
    if (!m) return null;
    var raw = m[0];
    var dec = (raw.split('.')[1] || '').length;
    var val = parseFloat(raw.replace(/,/g, ''));
    if (!isFinite(val)) return null;
    return { prefix: s.slice(0, m.index), suffix: s.slice(m.index + raw.length), value: val, decimals: dec, grouped: raw.indexOf(',') >= 0, text: raw };
  }
  function formatRoll(value, opts, base, toMeta) {
    var decimals = opts.decimals != null ? opts.decimals : (toMeta ? toMeta.decimals : (base ? base.decimals : 0));
    if (typeof opts.format === 'function') return String(opts.format(value));
    var grouped = toMeta ? toMeta.grouped : (base ? base.grouped : true);
    if (opts.group === false) grouped = false;
    var numTxt;
    if (opts.group === true) grouped = true;
    try {
      numTxt = new Intl.NumberFormat('ko-KR', {
        minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped
      }).format(value);
    } catch (e) {
      numTxt = grouped ? value.toLocaleString('ko-KR') : String(value);
      if (decimals) numTxt = value.toFixed(decimals);
    }
    var prefix = opts.prefix != null ? opts.prefix : (toMeta ? toMeta.prefix : (base ? base.prefix : ''));
    var suffix = opts.suffix != null ? opts.suffix : (toMeta ? toMeta.suffix : (base ? base.suffix : ''));
    return prefix + numTxt + suffix;
  }
  function rollNumber(el, to, opts) {
    if (!el) return null;
    opts = opts || {};
    var oldText = el.__ldsRollText != null ? el.__ldsRollText : String(el.textContent || '').trim();
    var base = parseNum(oldText);
    var toMeta = typeof to === 'string' ? parseNum(to) : null;
    var val = toMeta ? toMeta.value : Number(to);
    if (!isFinite(val)) return null;
    var targetText;
    if (typeof to === 'string' && toMeta && typeof opts.format !== 'function' && opts.decimals == null && opts.prefix == null && opts.suffix == null && opts.group == null) {
      targetText = to.trim();
    } else {
      targetText = formatRoll(val, opts, base, toMeta);
    }
    el.__ldsRollText = targetText;
    if (el.__ldsRollTimer) { clearTimeout(el.__ldsRollTimer); el.__ldsRollTimer = 0; }
    el.__ldsRollToken = (el.__ldsRollToken || 0) + 1;
    var token = el.__ldsRollToken;
    if (reduce) {
      el.__ldsRollBusy = true;
      el.textContent = targetText;
      setTimeout(function () { el.__ldsRollBusy = false; }, 0);
      return el;
    }
    var tgt = parseNum(targetText) || base;
    if (!tgt || !base) {
      el.textContent = targetText;
      return el;
    }
    var oldDigits = base.text.replace(/[^\d]/g, '').split('');
    var newDigits = tgt.text.replace(/[^\d]/g, '').split('');
    var hasPoint = tgt.text.indexOf('.') >= 0;
    var built = [];
    /* targetText 의 각 글자를 왼쪽→오른쪽으로 만들되, 숫자 자리는 오른쪽부터 자리를 맞춘다 */
    var digitIdxInTarget = 0;
    var totalNewDigits = newDigits.length;
    for (var i = 0; i < targetText.length; i++) {
      var ch = targetText.charAt(i);
      if (/[0-9]/.test(ch)) {
        digitIdxInTarget++;
        var fromRight = totalNewDigits - digitIdxInTarget; /* 0 = 1의 자리 */
        var oldCh = oldDigits.length ? oldDigits[oldDigits.length - 1 - fromRight] : undefined;
        if (oldCh == null) oldCh = '0';
        built.push({ type: 'digit', to: parseInt(ch, 10), from: parseInt(oldCh, 10) });
      } else {
        built.push({ type: 'char', ch: ch });
      }
    }
    el.__ldsRollBusy = true;
    while (el.firstChild) el.removeChild(el.firstChild);
    el.classList.add('lds-roll');
    var cols = [];
    built.forEach(function (b) {
      if (b.type === 'char') {
        var s = doc.createElement('span');
        s.className = 'lds-roll__c';
        s.textContent = b.ch;
        el.appendChild(s);
        return;
      }
      var d = doc.createElement('span');
      d.className = 'lds-roll__d';
      var col = doc.createElement('span');
      col.className = 'lds-roll__col';
      for (var k = 0; k < 10; k++) {
        var sp = doc.createElement('span');
        sp.textContent = String(k);
        col.appendChild(sp);
      }
      col.style.transition = 'none';
      col.style.transform = 'translateY(' + (-b.from) + 'em)';
      d.appendChild(col);
      el.appendChild(d);
      if (b.from !== b.to) cols.push({ col: col, to: b.to });
    });
    void el.offsetWidth;
    requestAnimationFrame(function () {
      if (el.__ldsRollToken !== token) return;
      cols.forEach(function (c) {
        c.col.style.transition = '';
        c.col.style.transform = 'translateY(' + (-c.to) + 'em)';
      });
    });
    var dur = num(opts.duration, 420);
    el.__ldsRollTimer = setTimeout(function () {
      if (el.__ldsRollToken !== token) return;
      el.__ldsRollTimer = 0;
      while (el.firstChild) el.removeChild(el.firstChild);
      el.appendChild(doc.createTextNode(targetText));
      el.classList.remove('lds-roll');
      el.setAttribute('data-lds-roll-value', targetText);
      setTimeout(function () { el.__ldsRollBusy = false; }, 0);
    }, dur + 60);
    return el;
  }

  /* ────────────────────────────────────────────────────────────── 32-6 뼈대 먼저 보이기 */
  function skeleton(el, opts) {
    if (!el) return null;
    opts = opts || {};
    while (el.firstChild) el.removeChild(el.firstChild);
    el.setAttribute('aria-busy', 'true');
    var group = doc.createElement('div');
    group.className = 'lds-skeleton-group';
    if (opts.title !== false) {
      var t = doc.createElement('span');
      t.className = 'lds-skeleton lds-skeleton--title';
      t.setAttribute('aria-hidden', 'true');
      group.appendChild(t);
    }
    if (opts.avatar) {
      var a = doc.createElement('span');
      a.className = 'lds-skeleton lds-skeleton--avatar';
      a.setAttribute('aria-hidden', 'true');
      group.appendChild(a);
    }
    var rows = opts.rows != null ? opts.rows : 3;
    for (var i = 0; i < rows; i++) {
      var l = doc.createElement('span');
      l.className = 'lds-skeleton lds-skeleton--text';
      l.setAttribute('aria-hidden', 'true');
      group.appendChild(l);
    }
    if (opts.block) {
      var b = doc.createElement('span');
      b.className = 'lds-skeleton lds-skeleton--block';
      b.setAttribute('aria-hidden', 'true');
      group.appendChild(b);
    }
    el.appendChild(group);
    var sr = doc.createElement('span');
    sr.textContent = opts.label || '불러오는 중';
    sr.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
    el.appendChild(sr);
    return group;
  }

  /* ────────────────────────────────────────────────────────────── 32-7 당기면 늘어나기 */
  function bindPull(el, opts) {
    if (!el || el.__ldsPullBound) return el;
    opts = opts || {};
    el.__ldsPullBound = true;
    el.classList.add('lds-pull');
    var content = opts.content || el.querySelector('[data-lds-pull-content]') || el.firstElementChild;
    if (!content || content === el) content = el;
    if (content !== el) content.classList.add('lds-pull__content');

    var startY = 0, pulling = false, active = false, dist = 0;
    var threshold = num(opts.threshold, 64);
    function damp(d) { var c = 0.45; return d * c / (1 + d * c / 180); }
    function begin(y) {
      if (el.scrollTop > 0) return;
      active = true; pulling = false; dist = 0; startY = y;
    }
    function move(y, ev) {
      if (!active) return;
      if (el.scrollTop > 0) { active = false; return; }
      var dy = y - startY;
      if (!pulling) {
        if (dy <= 0 || dy < 6) return;
        pulling = true;
        el.classList.add('is-pulling');
        el.classList.remove('is-returning');
      }
      if (reduce) return;
      dist = damp(dy);
      content.style.transform = 'translateY(' + dist.toFixed(1) + 'px)';
      if (ev && ev.cancelable) ev.preventDefault();
    }
    function end() {
      if (!active) return;
      active = false;
      if (!pulling) return;
      pulling = false;
      el.classList.remove('is-pulling');
      if (!reduce) {
        el.classList.add('is-returning');
        content.style.transform = '';
        clearTimeout(el.__ldsPullTimer);
        el.__ldsPullTimer = setTimeout(function () { el.classList.remove('is-returning'); }, 320);
      } else {
        content.style.transform = '';
      }
      if (dist >= threshold * 0.55 && typeof opts.onRefresh === 'function') {
        try { opts.onRefresh(); } catch (e) { /* 서비스 핸들러 오류는 서비스가 처리 */ }
      }
      dist = 0;
    }
    /* 터치: 페이지 스크롤과 충돌하지 않게 touch 이벤트로 처리 */
    el.addEventListener('touchstart', function (e) {
      if (e.touches && e.touches.length === 1) begin(e.touches[0].clientY);
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (e.touches && e.touches.length === 1) move(e.touches[0].clientY, e);
    }, { passive: false });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
    /* 마우스 드래그(데스크톱 확인용) */
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      begin(e.clientY);
    });
    el.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || !active) return;
      move(e.clientY, e);
    });
    el.addEventListener('pointerup', function (e) { if (e.pointerType === 'mouse') end(); });
    el.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') end(); });
    return el;
  }

  /* ────────────────────────────────────────────────────────────── 32-8 버튼 안 로딩 */
  function setButtonLoading(btn, on, opts) {
    if (!btn || !btn.classList) return btn;
    opts = opts || {};
    if (on) {
      if (btn.__ldsLoading) return btn;
      var cs = window.getComputedStyle ? getComputedStyle(btn) : null;
      btn.__ldsLoading = {
        fg: cs ? cs.color : '',
        ariaDisabled: btn.getAttribute('aria-disabled'),
        hadAriaDisabled: btn.hasAttribute('aria-disabled')
      };
      if (btn.__ldsLoading.fg) btn.style.setProperty('--lds-loading-fg', btn.__ldsLoading.fg);
      var sp = doc.createElement('span');
      sp.className = 'lds-spinner';
      sp.setAttribute('aria-hidden', 'true');
      btn.appendChild(sp);
      btn.classList.add('lds-btn-loading');
      btn.setAttribute('aria-busy', 'true');
      if (opts.disable !== false) btn.setAttribute('aria-disabled', 'true');
    } else {
      var st = btn.__ldsLoading;
      btn.classList.remove('lds-btn-loading');
      btn.removeAttribute('aria-busy');
      btn.style.removeProperty('--lds-loading-fg');
      var sp2 = btn.querySelector(':scope > .lds-spinner');
      if (sp2) sp2.remove();
      if (st) {
        if (!st.hadAriaDisabled) btn.removeAttribute('aria-disabled');
        else btn.setAttribute('aria-disabled', st.ariaDisabled == null ? 'true' : st.ariaDisabled);
      }
      btn.__ldsLoading = null;
    }
    return btn;
  }

  /* ────────────────────────────────────────────────────────────── 32-9 체크로 끝내기 */
  var CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"/><path d="m7.5 12.4 3 3 6-6.4"/></svg>';
  function setButtonDone(btn, opts) {
    if (!btn || !btn.classList) return btn;
    opts = opts || {};
    if (!btn.querySelector(':scope > .lds-btn-done__ic')) {
      var ic = doc.createElement('span');
      ic.className = 'lds-btn-done__ic';
      ic.setAttribute('aria-hidden', 'true');
      ic.innerHTML = CHECK_SVG;
      btn.insertBefore(ic, btn.firstChild);
    }
    btn.classList.remove('lds-btn-done');
    if (!reduce) { void btn.offsetWidth; btn.classList.add('lds-btn-done'); }
    btn.setAttribute('data-lds-done', 'true');
    if (opts.label != null) btn.setAttribute('data-lds-done-label', String(opts.label));
    if (opts.resetAfter) {
      clearTimeout(btn.__ldsDoneTimer);
      btn.__ldsDoneTimer = setTimeout(function () { setButtonDone.reset(btn); }, num(opts.resetAfter, 1600));
    }
    return btn;
  }
  setButtonDone.reset = function (btn) {
    if (!btn || !btn.classList) return;
    if (btn.__ldsDoneTimer) { clearTimeout(btn.__ldsDoneTimer); btn.__ldsDoneTimer = 0; }
    btn.classList.remove('lds-btn-done');
    btn.removeAttribute('data-lds-done');
    var ic = btn.querySelector(':scope > .lds-btn-done__ic');
    if (ic) ic.remove();
  };

  /* ────────────────────────────────────────────────────────────── 32-10 흐림에서 선명하게 */
  function blurOne(img) {
    if (!img || img.__ldsBlur) return;
    img.__ldsBlur = 1;
    var show = function () {
      img.classList.add('is-loaded');
      img.setAttribute('data-lds-loaded', 'true');
    };
    if (img.complete && img.naturalWidth > 0) { show(); return; }
    img.addEventListener('load', show, { once: true });
    img.addEventListener('error', function () {
      img.classList.add('is-loaded');
      img.setAttribute('data-lds-loaded', 'error');
    }, { once: true });
  }
  function blurImages(root) {
    root = root || doc;
    if (root.querySelectorAll) {
      [].forEach.call(root.querySelectorAll('img[data-lds-blur], img.lds-img-blur'), blurOne);
    }
    if (root.matches && root.matches('img[data-lds-blur], img.lds-img-blur')) blurOne(root);
  }

  /* ────────────────────────────────────────────────────────────── 자동 훅 · 초기화 */
  function observeRoll(el) {
    if (!el || el.__ldsRollObs) return;
    el.__ldsRollObs = 1;
    if (el.__ldsRollText == null) el.__ldsRollText = String(el.textContent || '').trim();
    if (!window.MutationObserver) return;
    var mo = new MutationObserver(function () {
      if (el.__ldsRollBusy) return;
      var next = String(el.textContent || '').trim();
      if (next === el.__ldsRollText) return;
      if (!parseNum(next)) { el.__ldsRollText = next; return; }
      rollNumber(el, next);
    });
    mo.observe(el, { childList: true, characterData: true, subtree: true });
  }

  function enhance(root) {
    root = root || doc;
    blurImages(root);
    if (root.querySelectorAll) {
      [].forEach.call(root.querySelectorAll('[data-lds-pull]'), function (el) {
        if (el.__ldsPullBound) return;
        var attr = el.getAttribute('data-lds-pull');
        var threshold = num(attr, 64);
        bindPull(el, { threshold: threshold });
      });
      [].forEach.call(root.querySelectorAll('[data-lds-roll]'), observeRoll);
      /* [data-lds-skeleton] 은 자리만 표시: 내용이 비어 있으면 뼈대를 채운다 */
      [].forEach.call(root.querySelectorAll('[data-lds-skeleton]'), function (el) {
        if (el.__ldsSkelDone) return;
        el.__ldsSkelDone = 1;
        if (!el.children.length && !String(el.textContent || '').trim()) {
          skeleton(el, { rows: num(el.getAttribute('data-lds-skeleton'), 3) });
        }
      });
    }
    if (root.matches) {
      if (root.matches('[data-lds-roll]')) observeRoll(root);
      if (root.matches('img[data-lds-blur], img.lds-img-blur')) blurOne(root);
    }
  }

  var inited = false;
  function init() {
    if (inited) return;
    inited = true;
    enhance(doc);
    /* 32-1 자동: [data-lds-heart] 좋아요 버튼 · [data-lds-burst="선택자"] 카드/사진 위 터뜨리기 */
    doc.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-lds-heart], [data-lds-burst]') : null;
      if (!btn) return;
      var attr = btn.getAttribute('data-lds-heart');
      var burstSel = btn.getAttribute('data-lds-burst');
      var targetSel = (attr && attr !== 'true' && attr !== '') ? attr : (burstSel || '');
      /* 이미 켜진 좋아요를 끄는 클릭은 터뜨리지 않는다(서비스가 aria-pressed 를 관리하는 경우) */
      if (btn.getAttribute('aria-pressed') === 'true' && !btn.hasAttribute('data-lds-burst-always')) return;
      var size = num(btn.getAttribute('data-lds-burst-size'), 0) || undefined;
      heartBurst(btn, { target: targetSel || btn, size: size });
    });
    /* 32-4 자동: 네이티브 invalid 이벤트에서 입력칸(또는 .lds-field 래퍼)을 흔든다 */
    doc.addEventListener('invalid', function (e) {
      var t = e.target;
      if (!t || !t.matches || !t.matches('input, select, textarea')) return;
      var box = t.closest('.lds-field, .field, .form-field') || t;
      shake(box, { invalid: false });
      if (box !== t && t.matches('input, select, textarea')) t.setAttribute('aria-invalid', 'true');
    }, true);
    /* 동적으로 추가된 노드(이미지·당김·숫자·스켈레톤)를 다시 훑는다 */
    if (window.MutationObserver && doc.body) {
      var pending = [], timer = 0;
      var flush = function () {
        timer = 0;
        var list = pending.slice(); pending.length = 0;
        list.forEach(function (n) { if (n && n.isConnected) enhance(n); });
      };
      new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          [].forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) pending.push(n); });
        });
        if (pending.length && !timer) timer = setTimeout(flush, 80);
      }).observe(doc.body, { childList: true, subtree: true });
    }
  }

  window.LDSMotion = {
    version: '5.10.0',
    get reducedMotion() { return reduce; },
    shake: shake,
    heartBurst: heartBurst,
    expandInPlace: expandInPlace,
    flip: expandInPlace,
    scrim: scrim,
    rollNumber: rollNumber,
    skeleton: skeleton,
    bindPull: bindPull,
    pull: bindPull,
    setButtonLoading: setButtonLoading,
    setButtonDone: setButtonDone,
    blurImages: blurImages,
    enhance: enhance,
    refresh: enhance
  };
  window.LdsMotion = window.LDSMotion;

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
