/* LDS §30 — 시스템 UI 금지: <select> · 보기 전환 · alert/confirm/prompt 를 LDS 컨트롤로 대체 (의존성 없음)
 *
 * 자동(서비스 HTML 수정 불필요)
 *  1) 모든 <select> → 같은 자리에 선택 버튼 + (PC) 팝오버 / (모바일) 바닥 시트 + 백드롭.
 *     원본 <select> 는 값·change 이벤트·폼 전송의 원천으로 남는다(value 를 코드로 바꿔도 버튼이 따라간다).
 *     제외: <select data-lds-native>, multiple, size>1.
 *  2) 아이콘만 있는 토글 버튼이 4개 이상 모인 묶음(예: 격자 2·3·4단·메이슨리) → 현재 아이콘 버튼 하나 + 선택 시트.
 *     묶음 요소에 data-lds-collapse 를 붙이면 개수·모양과 상관없이 접고, data-lds-collapse="off" 면 제외한다.
 *  3) 짧은 라벨: 옵션 글자에 괄호 덧말이 있으면 버튼에는 괄호 앞 말만 쓰고, 덧말은 시트에서 작은 글씨로 보여 준다.
 *     '추천순 (해설 있는 작품 먼저)' → 버튼 '추천순'. data-short 가 있으면 그 값이 우선한다.
 * 수동
 *  LdsControls.confirm(message, {title, ok, cancel, danger}) → Promise<boolean>
 *  LdsControls.toast(message)                               — 돌려받을 값이 없는 안내(alert 대체, 기본)
 *  LdsControls.alert(message, {title, ok})                  → Promise<void>
 *  LdsControls.prompt(message, {title, value, placeholder, ok, cancel}) → Promise<string|null>
 *  LdsControls.enhance(root?) · LdsControls.collapse(el)    — 동적으로 만든 요소를 직접 적용할 때
 */
(function () {
  'use strict';
  if (window.LdsControls) return;
  var d = document, de = d.documentElement;
  var NARROW = '(max-width: 720px)';
  var CHEV = '<svg class="lds-pick__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  var CHECK = '<svg class="lds-opt__ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  var XICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  var seq = 0;

  function el(tag, cls, html) { var e = d.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function narrow() { return window.matchMedia && matchMedia(NARROW).matches; }
  function split(text) {                       // '추천순 (해설 있는 작품 먼저)' → ['추천순', '해설 있는 작품 먼저']
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = t.match(/^(.*?)\s*[(（]([^)）]*)[)）]\s*$/);
    return m && m[1] ? [m[1].trim(), m[2].trim()] : [t, ''];
  }

  /* ── 시트·팝오버 한 개를 열고 닫는 공통 엔진 ───────────────────────────── */
  var active = null;
  function closeActive(restore) {
    var a = active; if (!a) return; active = null;
    d.removeEventListener('keydown', a.onKey, true);
    window.removeEventListener('resize', a.onResize);
    window.removeEventListener('scroll', a.onResize, true);
    a.sheet.classList.remove('is-in'); a.bd.classList.remove('is-in');
    de.classList.remove('lds-sheet-open');
    setTimeout(function () { a.sheet.remove(); a.bd.remove(); }, 200);
    if (a.trigger) { a.trigger.setAttribute('aria-expanded', 'false'); if (restore !== false) { try { a.trigger.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } } }
    if (a.onClose) a.onClose();
  }
  /** opts: {title, trigger, build(listEl), dialog, onClose} → {sheet, list} */
  function openSheet(opts) {
    closeActive(false);
    var bd = el('div', 'lds-bd'), sheet = el('div', 'lds-sheet' + (opts.dialog ? ' lds-sheet--dlg' : ' lds-sheet--pop'));
    sheet.setAttribute('role', opts.dialog ? 'alertdialog' : 'dialog'); sheet.setAttribute('aria-modal', 'true');
    var tid = 'lds-st-' + (++seq); sheet.setAttribute('aria-labelledby', tid);
    var list = null;
    if (opts.dialog) { sheet.innerHTML = ''; }
    else {
      sheet.innerHTML = '<div class="lds-sheet__h"><div class="lds-sheet__t" id="' + tid + '">' + esc(opts.title || '선택') + '</div><button type="button" class="lds-sheet__x" aria-label="닫기">' + XICON + '</button></div><div class="lds-sheet__l" role="listbox"></div>';
      list = sheet.querySelector('.lds-sheet__l'); sheet.querySelector('.lds-sheet__x').addEventListener('click', function () { closeActive(); });
    }
    d.body.appendChild(bd); d.body.appendChild(sheet);
    bd.addEventListener('click', function () { closeActive(); });
    if (opts.build) opts.build(list, sheet);
    if (!opts.dialog && !narrow() && opts.trigger) place();
    else if (!opts.dialog && opts.trigger) { /* 모바일 시트: CSS 가 바닥에 붙인다 */ }
    function place() {
      var r = opts.trigger.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, gap = 8;
      sheet.style.minWidth = Math.max(r.width, 200) + 'px'; sheet.style.maxWidth = Math.min(360, vw - 16) + 'px';
      var below = vh - r.bottom - gap - 8, above = r.top - gap - 8, h = Math.min(sheet.scrollHeight, 420);
      var up = below < Math.min(h, 220) && above > below, mh = Math.max(160, Math.min(420, up ? above : below));
      sheet.style.maxHeight = mh + 'px';
      var left = Math.min(Math.max(8, r.left), vw - sheet.offsetWidth - 8);
      sheet.style.left = left + 'px'; sheet.style.right = 'auto';
      if (up) { sheet.style.top = 'auto'; sheet.style.bottom = (vh - r.top + gap) + 'px'; } else { sheet.style.bottom = 'auto'; sheet.style.top = (r.bottom + gap) + 'px'; }
    }
    var a = active = { sheet: sheet, bd: bd, trigger: opts.trigger || null, onClose: opts.onClose,
      onResize: function () { if (!opts.dialog && !narrow() && opts.trigger) place(); },
      onKey: function (e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeActive(); return; }
        if (e.key === 'Tab') { var f = sheet.querySelectorAll('button:not([disabled]), input, [tabindex="0"]'); if (!f.length) return; var first = f[0], last = f[f.length - 1]; if (e.shiftKey && d.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && d.activeElement === last) { e.preventDefault(); first.focus(); } return; }
        if (!list) return;
        var items = [].slice.call(list.querySelectorAll('.lds-opt:not([disabled])')), i = items.indexOf(d.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); (items[i - 1] || items[items.length - 1]).focus(); }
        else if (e.key === 'Home') { e.preventDefault(); items[0] && items[0].focus(); }
        else if (e.key === 'End') { e.preventDefault(); items[items.length - 1] && items[items.length - 1].focus(); }
      } };
    d.addEventListener('keydown', a.onKey, true); window.addEventListener('resize', a.onResize); window.addEventListener('scroll', a.onResize, true);
    de.classList.toggle('lds-sheet-open', narrow() || !!opts.dialog);
    if (opts.trigger) opts.trigger.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(function () { bd.classList.add('is-in'); sheet.classList.add('is-in'); });
    return { sheet: sheet, list: list };
  }

  function optRow(o) {
    var b = el('button', 'lds-opt'); b.type = 'button'; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', o.selected ? 'true' : 'false');
    if (o.disabled) b.disabled = true;
    b.innerHTML = (o.icon ? '<span class="lds-opt__ic">' + o.icon + '</span>' : '') +
      '<span class="lds-opt__t"><span class="lds-opt__n">' + esc(o.name) + '</span>' + (o.desc ? '<span class="lds-opt__d">' + esc(o.desc) + '</span>' : '') + '</span>' + CHECK;
    return b;
  }

  /* ── <select> 대체 ─────────────────────────────────────────────────────── */
  function enhanceSelect(sel) {
    if (sel.__lds || sel.hasAttribute('data-lds-native') || sel.multiple || sel.size > 1) return;
    /* 이미 다른 스크립트·서비스 마크업이 커스텀 버튼을 붙인 select는 두 번 장식하지 않는다(§30-8) */
    if (sel.classList.contains('lds-sel-native') || (sel.nextElementSibling && sel.nextElementSibling.classList && sel.nextElementSibling.classList.contains('lds-pick'))) return;
    sel.__lds = 1;
    var btn = el('button', 'lds-pick ' + (sel.className || '').replace(/\blds-sel-native\b/g, '').trim());
    btn.type = 'button'; btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<span class="lds-pick__v"></span>' + CHEV;
    var lab = sel.getAttribute('aria-label') || (sel.id && d.querySelector('label[for="' + sel.id + '"]') ? d.querySelector('label[for="' + sel.id + '"]').textContent.trim() : '') || '선택';
    function current() { var o = sel.options[sel.selectedIndex]; return o || null; }
    function label(o) { if (!o) return ''; return o.getAttribute('data-short') || split(o.textContent)[0]; }
    function optionCount() {
      var n = 0; for (var i = 0; i < sel.options.length; i++) if (!sel.options[i].hidden) n++; return n;
    }
    function sync() {
      var o = current(), n = optionCount();
      /* 옵션이 0개면 글자 없는 빈 버튼이 되므로 숨긴다. 옵션이 뒤에 채워지면 MutationObserver 가 다시 보인다(§30-8). */
      var fallback = o ? label(o) : (sel.getAttribute('data-placeholder') || sel.getAttribute('aria-label') || lab);
      btn.querySelector('.lds-pick__v').textContent = fallback || '';
      btn.setAttribute('aria-label', n ? (lab + ': ' + (o ? split(o.textContent)[0] : '')) : (fallback || lab));
      btn.disabled = sel.disabled || !n;
      btn.hidden = sel.hidden || sel.style.display === 'none' || !n;
    }
    sel.classList.add('lds-sel-native'); sel.setAttribute('tabindex', '-1'); sel.setAttribute('aria-hidden', 'true');
    sel.parentNode.insertBefore(btn, sel.nextSibling); sync();
    /* 코드가 sel.value / selectedIndex 를 바꿔도 버튼이 따라간다 */
    ['value', 'selectedIndex'].forEach(function (p) {
      var desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, p); if (!desc) return;
      Object.defineProperty(sel, p, { configurable: true, get: function () { return desc.get.call(sel); }, set: function (v) { desc.set.call(sel, v); sync(); } });
    });
    sel.addEventListener('change', sync);
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'style', 'selected'] });
    var lbl = sel.id ? d.querySelector('label[for="' + sel.id + '"]') : null;
    if (lbl) lbl.addEventListener('click', function (e) { e.preventDefault(); btn.focus(); });

    function pick(i) {
      closeActive();
      if (sel.selectedIndex === i) return;
      var desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex'); desc.set.call(sel, i); sync();
      sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function open() {
      if (btn.disabled || !optionCount()) return;
      var r = openSheet({ title: lab, trigger: btn, build: function (list) {
        var cur = sel.selectedIndex, focusEl = null;
        [].forEach.call(sel.children, function (ch) {
          var group = ch.tagName === 'OPTGROUP' ? ch : null, opts = group ? [].slice.call(ch.children) : [ch];
          if (group) list.appendChild(el('div', 'lds-sheet__g', esc(group.label)));
          opts.forEach(function (o) {
            if (o.tagName !== 'OPTION' || o.hidden) return;
            var sp = split(o.textContent), row = optRow({ name: o.getAttribute('data-short') || sp[0], desc: o.getAttribute('data-desc') || sp[1], selected: o.index === cur, disabled: o.disabled || (group && group.disabled) });
            row.addEventListener('click', function () { pick(o.index); });
            list.appendChild(row); if (o.index === cur) focusEl = row;
          });
        });
        setTimeout(function () { var f = focusEl || list.querySelector('.lds-opt:not([disabled])'); if (f) { f.focus({ preventScroll: true }); f.scrollIntoView({ block: 'nearest' }); } }, 30);
      } });
      return r;
    }
    btn.addEventListener('click', function () { if (active && active.trigger === btn) closeActive(); else open(); });
    btn.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); } });
  }

  /* ── 아이콘 토글 묶음 → 버튼 하나 + 시트 ─────────────────────────────── */
  function isToggleBtn(b) { return b.tagName === 'BUTTON' && (b.hasAttribute('aria-pressed') || b.hasAttribute('data-view') || b.hasAttribute('aria-selected')); }
  function hasVisibleText(b) { var t = ''; [].forEach.call(b.childNodes, function (n) { if (n.nodeType === 3) t += n.textContent; else if (n.nodeType === 1 && n.tagName !== 'svg' && n.tagName !== 'SVG' && !/\bsr-only\b/.test(n.className || '')) t += n.textContent; }); return !!t.trim(); }
  function isOn(b) { return b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true' || b.classList.contains('on') || b.classList.contains('active') || b.classList.contains('is-on'); }
  function btnName(b) { return (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').replace(/\s+/g, ' ').trim(); }
  function collapse(box) {
    if (!box || box.__ldsCol || box.getAttribute('data-lds-collapse') === 'off') return;
    var btns = [].filter.call(box.children, isToggleBtn); if (btns.length < 2) return;
    var forced = box.hasAttribute('data-lds-collapse') && box.getAttribute('data-lds-collapse') !== 'off';
    if (!forced && (btns.length < 4 || [].some.call(box.children, function (c) { return !isToggleBtn(c) && (c.tagName === 'BUTTON' || c.tagName === 'A' || c.tagName === 'INPUT' || (c.textContent || '').trim()); }) || btns.some(hasVisibleText) || !btns.every(function (b) { return b.querySelector('svg, img'); }))) return;
    box.__ldsCol = 1; box.classList.add('lds-collapsed');
    var title = box.getAttribute('aria-label') || '보기 방식';
    var trig = el('button', 'lds-pick lds-pick--icon'); trig.type = 'button'; trig.setAttribute('aria-haspopup', 'listbox'); trig.setAttribute('aria-expanded', 'false');
    box.appendChild(trig);
    function iconOf(b) { var s = b.querySelector('svg'); return s ? s.outerHTML : (b.querySelector('img') ? b.querySelector('img').outerHTML : ''); }
    function sync() { var on = btns.filter(isOn)[0] || btns[0]; trig.innerHTML = '<span class="lds-pick__ic">' + iconOf(on) + '</span>'; trig.setAttribute('aria-label', title + ': ' + btnName(on)); trig.title = title; }
    sync();
    btns.forEach(function (b) { new MutationObserver(sync).observe(b, { attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'class'] }); });
    trig.addEventListener('click', function () {
      if (active && active.trigger === trig) { closeActive(); return; }
      openSheet({ title: title, trigger: trig, build: function (list) {
        var focusEl = null;
        btns.forEach(function (b) {
          var row = optRow({ name: btnName(b), icon: iconOf(b), selected: isOn(b), disabled: b.disabled });
          row.addEventListener('click', function () { closeActive(); b.click(); setTimeout(sync, 0); });
          list.appendChild(row); if (isOn(b)) focusEl = row;
        });
        setTimeout(function () { var f = focusEl || list.querySelector('.lds-opt'); if (f) f.focus({ preventScroll: true }); }, 30);
      } });
    });
  }

  function enhance(root) {
    root = root || d;
    if (root.tagName === 'SELECT') enhanceSelect(root);
    [].forEach.call(root.querySelectorAll ? root.querySelectorAll('select') : [], enhanceSelect);
    var boxes = root.querySelectorAll ? [].slice.call(root.querySelectorAll('[data-lds-collapse], .view-switch, [role="group"], [role="radiogroup"], [role="toolbar"]')) : [];
    if (root.getAttribute && root.matches && root.matches('[data-lds-collapse], [role="group"], .view-switch')) boxes.push(root);
    boxes.forEach(collapse);
  }

  /* ── 다이얼로그 ────────────────────────────────────────────────────────── */
  function dialog(kind, message, o) {
    o = o || {};
    return new Promise(function (resolve) {
      var done = false, input = null;
      function finish(v) { if (done) return; done = true; closeActive(); resolve(v); }
      var cancelVal = kind === 'prompt' ? null : (kind === 'confirm' ? false : undefined);
      openSheet({ dialog: true, onClose: function () { if (!done) { done = true; resolve(cancelVal); } }, build: function (list, sheet) {
        var tid = sheet.getAttribute('aria-labelledby');
        sheet.innerHTML = '<div class="lds-dlg__b">' + (o.title ? '<h2 class="lds-dlg__t" id="' + tid + '">' + esc(o.title) + '</h2>' : '') +
          '<p class="lds-dlg__m"' + (o.title ? '' : ' id="' + tid + '"') + '>' + esc(message) + '</p>' +
          (kind === 'prompt' ? '<input class="lds-dlg__i" type="text" value="' + esc(o.value || '') + '" placeholder="' + esc(o.placeholder || '') + '" data-lds-native>' : '') + '</div>' +
          '<div class="lds-dlg__f">' + (kind === 'alert' ? '' : '<button type="button" class="lds-dlg__btn" data-x="cancel">' + esc(o.cancel || '취소') + '</button>') +
          '<button type="button" class="lds-dlg__btn ' + (o.danger ? 'lds-dlg__btn--danger' : 'lds-dlg__btn--ok') + '" data-x="ok">' + esc(o.ok || '확인') + '</button></div>';
        input = sheet.querySelector('input');
        sheet.querySelector('[data-x="ok"]').addEventListener('click', function () { finish(kind === 'prompt' ? input.value : (kind === 'confirm' ? true : undefined)); });
        var c = sheet.querySelector('[data-x="cancel"]'); if (c) c.addEventListener('click', function () { finish(cancelVal); });
        if (input) input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(input.value); } });
        setTimeout(function () { (input || sheet.querySelector('[data-x="ok"]')).focus(); if (input) input.select(); }, 30);
      } });
    });
  }

  var toastWrap = null;
  function toast(msg) {
    if (!toastWrap || !toastWrap.isConnected) { toastWrap = el('div', 'lds-toast-wrap'); toastWrap.setAttribute('role', 'status'); toastWrap.setAttribute('aria-live', 'polite'); d.body.appendChild(toastWrap); }
    var t = el('div', 'lds-toast'); t.textContent = String(msg == null ? '' : msg); toastWrap.appendChild(t);
    setTimeout(function () { t.classList.add('is-out'); setTimeout(function () { t.remove(); }, 240); }, 3200);
  }

  window.LdsControls = {
    version: '1.2.0', toast: toast, enhance: enhance, collapse: collapse, close: closeActive,
    confirm: function (m, o) { return dialog('confirm', m, o); },
    alert: function (m, o) { return dialog('alert', m, o); },
    prompt: function (m, o) { return dialog('prompt', m, o); }
  };

  /* 돌려받을 값이 없는 window.alert 는 토스트로 대체(시스템 알림창 금지). confirm/prompt 는 동기 값이 필요해 LdsControls 로 직접 바꿔야 한다. */
  if (!d.documentElement.hasAttribute('data-lds-native-alert')) window.alert = function (m) { toast(m); };

  function init() {
    enhance(d);
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { [].forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) enhance(n); }); });
    }).observe(de, { childList: true, subtree: true });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', init); else init();
})();
