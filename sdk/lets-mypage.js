/* 렛츠 서비스별 마이페이지 — 페이지 (lets-mypage.js · v1 · 2026-12-11)
   ────────────────────────────────────────────────────────────────────────
   모든 렛츠 서비스가 이 파일 하나로 '자기 서비스의 마이페이지 페이지'를 그린다.

     <html data-lets-app="asset" data-lets-nobar data-lets-noview>
     <body><div id="lets-mypage"></div>
     <script src="https://pyw31337.github.io/lets/sdk/lets-auth.js?v=…"></script>
     <script src="https://pyw31337.github.io/lets/sdk/lets-mypage.js?v=…"></script>

   지키는 세 가지 (2026-12-11 사용자 지시)
     1. 마이페이지는 모달·바텀시트가 아니라 페이지다.
     2. 이 화면에는 '이 서비스'의 기록만 보인다 — 좋아요·최근 본·메모·취향·알림 모두 ?app= 이 서비스다.
        다른 서비스의 활동, 서비스 통합 목록은 절대 넣지 않는다.
     3. 디자인은 LDS 하나로 — 라이트 배경·구분선·여백·굵은 타이포, 박스 중첩 없음.
*/(function () {
  'use strict';
  const A = window.LetsAuth;
  if (!A) {
      /* lets-auth.js 가 defer 로 늦게 오는 페이지에서도 빈 화면이 되지 않게 한 번 다시 불러온다 */
      const self = document.currentScript && document.currentScript.src;
      if (self && document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
          const s = document.createElement('script'); s.src = self; document.body.appendChild(s);
        }, { once: true });
      }
      return;
    }
  const SELF = (document.currentScript && document.currentScript.src) || '';
  const SDK = SELF.replace(/\/[^/]*$/, '');

  const root = document.documentElement;
  const APP = root.getAttribute('data-lets-app') || A.app || 'lets';
  const NAME = (A.apps && A.apps[APP]) || APP;
  /* 머리말 왼쪽 서비스명은 영어로 쓴다(LDS §16, 2026-12-24 사용자 지시) */
  const NAME_EN = ({ lets: "Let's Hub", news: "Let's News", people: "Let's People", insu: "Let's Insu", law: "Let's Law",
    asset: "Let's Asset", music: "Let's Music", art: "Let's Art", calendar: "Let's Calendar", cctv: "Let's View",
    culture: 'Culture Flow', camp: "Let's Camp", meat: "Let's Meat", pick: "Let's Pick", hair: "Let's Hair",
    all: 'Portfolio', cart: "Let's Cart", metro: "Let's Metro" })[APP] || NAME;
  /* 서비스 루트 — me.html 이 놓인 자리에서 만든다(서비스마다 주소가 달라도 그대로 동작) */
  const BASE = (function () {
    const b = root.getAttribute('data-lets-base');
    if (b) { try { return new URL(b, location.href).href.replace(/\/?$/, '/'); } catch (e) { /* 아래로 */ } }
    return location.origin + location.pathname.replace(/[^/]*$/, '');
  })();

  /* ---------------------------------------------------------------- 아이콘 */
  const ICON = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    arrow: '<path d="M6 12h12M13 6l6 6-6 6"/>',
    heart: '<path d="M12 20s-7-4.4-9-9.2C1.7 7.5 4 4.5 7.2 4.5c2 0 3.5 1.1 4.8 2.8 1.3-1.7 2.8-2.8 4.8-2.8 3.2 0 5.5 3 4.2 6.3C19 15.6 12 20 12 20z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    note: '<path d="M4 5h16v11l-4 4H4z"/><path d="M8 9h8M8 13h5"/>',
    thumbUp: '<path d="M7 21V9l4.2-6 1.3 1a3 3 0 0 1 1 2.3V9h4.2a2 2 0 0 1 2 2.4l-1.2 7A2.2 2.2 0 0 1 16.3 20H7Z"/><path d="M3 9h4v12H3z"/>',
    thumbDown: '<path d="M17 3v12l-4.2 6-1.3-1a3 3 0 0 1-1-2.3V15H6.3a2 2 0 0 1-2-2.4l1.2-7A2.2 2.2 0 0 1 7.7 4H17Z"/><path d="M21 15h-4V3h4z"/>',
    bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.2"/>',
  };
  const svg = (k, cls) => `<svg class="${cls || ''}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[k] || ''}</svg>`;
  const esc = (s) => A.esc(s == null ? '' : s);
  const fmt = (iso) => A.fmtTime(iso);

  /* ---------------------------------------------------------------- 서비스별 설정
     quick : 그 서비스 안에서만 여는 바로가기(다른 서비스 주소는 넣지 않는다)
     extra : 그 서비스 고유의 블록(필수 — §24-1-4). 아래 EXT 에 함수로 둔다.
             공통 템플릿 복붙 금지: 서비스에 맞는 활동·통계·설정을 최소 1개 넣는다.
             계정·로그인이 없는 서비스는 예외 사유를 config/lds_common_rules.json 에 남긴다. */
  const CONF = {
    lets:    { quick: [] },
    asset:   { quick: [['내 자산관리', '#/me'], ['관심 종목', '#/watch'], ['종목 비교', 'compare.html']], extra: 'asset' },
    art:     { quick: [['내 컬렉션', 'collection.html'], ['내 액자', 'settings.html'], ['액자모드', 'frame.html']] },
    cart:    { quick: [['장바구니·관심', 'my/'], ['가격 트래커', 'tracker/'], ['내 취향', 'taste.html'], ['카트 허브', 'hub/']] },
    music:   { quick: [['플레이리스트', 'playlists.html'], ['내 취향', 'taste.html'], ['수집 현황', 'stats.html']], extra: 'music' },
    news:    { quick: [['내 취향', 'taste/'], ['아카이브', './']] },
    people:  { quick: [['인물·관계', 'relations.html'], ['내 취향', 'taste.html']] },
    insu:    { quick: [['보험 비교', 'compare.html'], ['청구 판단', 'claim.html'], ['약관 찾기', 'terms.html']], extra: 'insu', guest: '로그인하면 렛츠인슈의 비교 담은 상품·최근 본 약관과 계정 설정이 이 화면에 모입니다.' },
    law:     { quick: [['판례', 'cases.html'], ['법령', 'statutes.html'], ['분쟁', 'disputes.html']], extra: 'law', guest: '로그인하면 렛츠로의 하트한 판례·법령과 최근 본 기록, 계정 설정이 이 화면에 모입니다.' },
    culture: { quick: [['공연 찾기', './']] },
    camp:    { quick: [['캠핑장 찾기', './'], ['내 취향', '#/taste'], ['비교', '#/compare'], ['예약 오픈 알림', '#/alerts']], extra: 'camp', guest: '로그인하면 렛츠캠핑에서 찜한 캠핑장·관심 지역과 내 캠핑 취향 조건이 이 화면에 모입니다.' },
    cctv:    { quick: [['렛츠 뷰 열기', './'], ['저장한 장소와 영상', './?mode=saved']], extra: 'cctv', guest: '로그인하면 렛츠뷰에서 즐겨찾는 CCTV·최근 본 CCTV와 검색 기록이 이 화면에 모입니다.' },
    hair:    { quick: [['홈', './'], ['헤어 카탈로그', 'catalog/'], ['360° 스튜디오', 'studio.html']], extra: 'hair', guest: '로그인하면 제이헤어의 예약 안내와 저장한 헤어스타일·선호 시술 메모가 계정에 함께 저장됩니다.' },
    pick:    { quick: [['홈', './'], ['영상 저장', 'downloader.html'], ['설치 방법', './#install']], extra: 'pick', guest: '로그인하면 렛츠픽의 최근 저장 기록과 계정 설정이 이 화면에 모입니다.' },
    meat:    { quick: [['홈', './']], extra: 'meat', guest: '로그인하면 렛츠미트의 하트한 품목·가격 알림 기준과 최근 본 한우·삼겹살 기록이 이 화면에 모입니다.' },
    metro:   { quick: [['홈', './']], extra: 'metro', guest: '로그인하면 렛츠메트로의 즐겨찾는 역·자주 가는 경로와 계정 설정이 이 화면에 모입니다.' },
    calendar:{ quick: [['달력 열기', './']], extra: 'calendar', guest: '로그인하면 렛츠캘린더의 알림 설정과 내 달력 바로가기가 이 화면에 모입니다.' },
    all:     { quick: [['작업 보기', './']] },
  };
  const CONF_APP = CONF[APP] || { quick: [['홈', './']] };
  const href = (p) => {
    const s = String(p == null ? '' : p);
    if (/^https?:/.test(s)) return s;
    /* '#/me' 같은 해시 경로는 이 페이지가 아니라 서비스 루트에 붙인다 */
    if (s.charAt(0) === '#') return BASE + s;
    try { return new URL(s, BASE).href; } catch (e) { return BASE + s.replace(/^\//, ''); }
  };

  /* ---------------------------------------------------------------- 상태 */
  const TABS = [
    ['likes', '좋아요', 'heart'],
    ['views', '최근 본', 'clock'],
    ['comments', '메모', 'note'],
    ['prefs', '취향', 'thumbUp'],
    ['alerts', '알림', 'bell'],
  ];
  const S = { tab: 'likes', shown: 40, counts: null, busy: false, cache: {} };
  const PAGE = 40;
  let host = document.getElementById('lets-mypage');
  if (!host) { host = document.createElement('div'); document.body.appendChild(host); }
  host.className = 'mp';
  /* 드로어 등 다른 곳에서 바꾼 설정도 본문 설정 섹션에 바로 맞춘다 */
  document.addEventListener('lets:settings', (e) => {
    const s = e.detail || {};
    host.querySelectorAll('[data-mp-seg]').forEach((seg) => {
      seg.querySelectorAll('[data-mp-v]').forEach((x) =>
        x.setAttribute('aria-checked', String(s[seg.dataset.mpSeg] === x.dataset.mpV)));
    });
  });

  /* ---------------------------------------------------------------- 스타일 */
  if (!document.querySelector('link[data-lets-mypage]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.setAttribute('data-lets-mypage', '');
    l.href = SDK + '/lets-mypage.css?v=20261220a';
    document.head.appendChild(l);
  }

  /* ---------------------------------------------------------------- 조각 */
  function topBar() {
    return `<header class="mp-top"><div class="mp-topin">
      <a class="mp-back" href="${esc(BASE)}">${svg('back')}${esc(NAME_EN)}</a>
      <span class="mp-topname">마이페이지</span>
    </div></header>`;
  }

  function guestBody() {
    return `<div class="mp-wrap">
      <div class="mp-head">
        <p class="mp-eyebrow">${esc(NAME)}</p>
        <h1>마이페이지</h1>
      </div>
      <div class="mp-guest">
        <p>${CONF_APP.guest ? esc(CONF_APP.guest) : `로그인하면 ${esc(NAME)}에서 누른 <b>좋아요</b>·최근 본·메모·취향과 이 서비스의 알림이 이 화면에 모입니다.`}</p>
        <button type="button" class="mp-login" data-lauth="login">로그인 · 회원가입</button>
        </div>
        ${extBody()}
        ${settingsBody()}
        </div>`;
  }

  function headBody() {
    const u = A.user || {};
    const initial = String(u.name || u.email || '?').trim().slice(0, 1).toUpperCase();
    return `<div class="mp-head">
        <p class="mp-eyebrow">${esc(NAME)}</p>
        <h1>마이페이지</h1>
        <div class="mp-who">
          <span class="mp-av">${esc(initial)}</span>
          <span class="mp-whotx"><b>${esc(u.name || '이름 없음')}</b><span>${esc(u.email || '')}</span></span>
          <button type="button" class="mp-out" data-out>로그아웃</button>
        </div>
      </div>`;
  }

  function statsBody() {
    const c = S.counts || {};
    const cell = (n, l) => `<div class="mp-stat"><b>${c[n] == null ? '—' : c[n]}</b><span>${l}</span></div>`;
    return `<div class="mp-stats">
      ${cell('likes', '좋아요')}${cell('views', '최근 본')}${cell('comments', '메모')}${cell('prefs', '취향 표시')}
    </div>`;
  }

  function quickBody() {
    const links = (CONF_APP.quick || []).filter(([, p]) => p);
    if (!links.length) return '';
    return `<nav class="mp-quick" aria-label="${esc(NAME)} 바로가기">${links.map(([t, p]) =>
      `<a href="${esc(href(p))}">${esc(t)}${svg('arrow')}</a>`).join('')}</nav>`;
  }

  function extBody() {
    return CONF_APP.extra ? `<div class="mp-ext" data-ext aria-live="polite"></div>` : '';
  }

  function tabsBody() {
    const c = S.counts || {};
    return `<nav class="mp-tabs" role="tablist" aria-label="${esc(NAME)} 내 기록">${TABS.map(([k, l, i]) =>
      `<button type="button" role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${l}${c[k] ? `<span class="n">${c[k]}</span>` : ''}</button>`).join('')}</nav>`;
  }

  function toolbarBody() {
    return `<div class="mp-toolbar"><span data-count></span><span data-tools></span></div>`;
  }

    /* 설정 — 드로어를 열지 않아도 마이페이지 본문에 직접 노출한다.
       다크 모드·글자 크기는 LetsAuth 설정(html[data-lets-theme]/[data-lets-fs])을 그대로 쓰고,
       알림 설정은 이 서비스(APP) 것만 보여 준다. */
    function settingsBody() {
      const s = A.settings || {};
      const seg = (key, label, opts) => `<div class="mp-seg" data-mp-seg="${key}" role="radiogroup" aria-label="${label}">${opts.map(([v, t]) =>
        `<button type="button" role="radio" data-mp-v="${v}" aria-checked="${s[key] === v}">${t}</button>`).join('')}</div>`;
      return `<section class="mp-settings" aria-label="설정">
        <h2>설정</h2>
        <div class="mp-setrow"><span class="lb">다크 모드</span>
          ${seg('theme', '다크 모드', [['light', '밝게'], ['dark', '어둡게'], ['system', '시스템']])}</div>
        <div class="mp-setrow"><span class="lb">글자 크기</span>
          ${seg('font_scale', '글자 크기', [['sm', '작게'], ['md', '보통'], ['lg', '크게']])}</div>
        <div class="mp-setrow"><span class="lb">알림 설정</span>
          <span class="mp-notify" data-mp-notify>${A.token ? '불러오는 중…' : '로그인하면 이 서비스의 알림 수신을 정할 수 있습니다.'}</span></div>
        <p class="mp-setfine">로그인하면 렛츠의 모든 서비스에서 같은 화면 설정이 적용됩니다.</p>
      </section>`;
    }

    function accountBody() {
    const u = A.user || {};
    return `<section class="mp-account">
      <h2>계정</h2>
      <div class="mp-arow"><span class="lb">이름</span><span class="vl" data-name>${esc(u.name || '—')}</span>
        <button type="button" class="act" data-rename>바꾸기</button></div>
      <div class="mp-arow"><span class="lb">이메일</span><span class="vl">${esc(u.email || '—')}</span></div>
      <div class="mp-arow"><span class="lb">간편 로그인</span><span class="vl" data-mp-links>확인 중…</span></div>
      <div class="mp-arow"><span class="lb">로그인 기기</span><span class="vl">이 기기에서 로그인되어 있습니다</span>
        <button type="button" class="act" data-revoke>다른 기기 로그아웃</button></div>
      <div class="mp-arow"><span class="lb">로그아웃</span><span class="vl">이 기기에서만 나갑니다</span>
        <button type="button" class="act danger" data-out>로그아웃</button></div>
    </section>`;
  }

  function render() {
    if (!A.token || !A.user) { host.innerHTML = topBar() + guestBody(); bindSettings(); loadExt(); return; }
    host.innerHTML = topBar() + `<div class="mp-wrap">
      ${headBody()}
      ${statsBody()}
      ${quickBody()}
      ${extBody()}
      ${tabsBody()}
      ${toolbarBody()}
      <div data-list><div class="mp-load">불러오는 중…</div></div>
      ${settingsBody()}        ${accountBody()}
    </div>`;
    bind();
    loadCounts();
    loadExt();
    paintList();
  }

  /* ---------------------------------------------------------------- 이벤트 */
  function bind() {
    bindTabs();      bindSettings();
    host.querySelectorAll('[data-out]').forEach((b) => b.addEventListener('click', async () => {
      await A.logout(); S.cache = {}; S.counts = null; render();
    }));
    const rv = host.querySelector('[data-revoke]');
    if (rv) rv.addEventListener('click', async () => {
      if (!(await A.confirm('이 기기를 빼고 다른 기기의 로그인을 모두 끝낼까요?', { title: '다른 기기 로그아웃', ok: '로그아웃', danger: true }))) return;
      try { await A.revokeSessions({ all_others: true }); A.toast('다른 기기를 로그아웃했습니다'); } catch (e) { A.toast(e.message || '하지 못했습니다'); }
    });
    const rn = host.querySelector('[data-rename]');
    if (rn) rn.addEventListener('click', () => renameInline());
    paintLinks();
  }

      /* 연결된 간편 로그인(구글·네이버·카카오). 연결 안 된 것은 눌러서 지금 로그인한 계정에 붙인다. */
      async function paintLinks() {
        const box = host.querySelector('[data-mp-links]');
        if (!box) return;
        const names = { google: '구글', naver: '네이버', kakao: '카카오' };
        let linked = [];
        let canLink = false;
        try { const me = await A.me(); linked = me.providers || []; canLink = 'provider_emails' in me; } catch (e) { box.textContent = '확인하지 못했습니다'; return; }
        box.innerHTML = Object.keys(names).map((p) => linked.includes(p) || !canLink      /* 연결 기능이 없는 옛 서버에서는 버튼 대신 상태만 */
          ? `<span class="mp-lnk ${linked.includes(p) ? 'on' : ''}">${names[p]}${linked.includes(p) ? ' 연결됨' : ' 미연결'}</span>`
          : `<button type="button" class="act mp-lnk" data-mp-link="${p}">${names[p]} 연결하기</button>`).join(' ');
        box.querySelectorAll('[data-mp-link]').forEach((b) => b.addEventListener('click', async () => {
          try { await A.linkProvider(b.dataset.mpLink); } catch (e) { A.toast(e.message || '연결하지 못했습니다'); }
        }));
      }

      function bindSettings() {
      host.querySelectorAll('[data-mp-seg]').forEach((seg) => {
        seg.addEventListener('click', (e) => {
          const b = e.target.closest('[data-mp-v]');
          if (!b || !seg.contains(b)) return;
          seg.querySelectorAll('[data-mp-v]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
          A.setSettings({ [seg.dataset.mpSeg]: b.dataset.mpV });
          if (A.user) A.toast('설정을 저장했습니다');
        });
      });
      loadNotify();
    }

    async function loadNotify() {
      const box = host.querySelector('[data-mp-notify]');
      if (!box || !A.token) return;
      try {
        const prefs = await A.notifyPrefs();
        if (!host.contains(box)) return;
        const p = (prefs.apps && prefs.apps[APP]) || prefs.defaults || {};
        box.innerHTML = `<span>${esc(NAME)}</span>
          <label><input type="checkbox" data-mp-k="inapp" ${p.inapp ? 'checked' : ''}>앱 안</label>
          <label><input type="checkbox" data-mp-k="push" ${p.push ? 'checked' : ''}>푸시</label>`;
        box.querySelectorAll('input[data-mp-k]').forEach((cb) => cb.addEventListener('change', async () => {
          const patch = {};
          box.querySelectorAll('input[data-mp-k]').forEach((x) => { patch[x.dataset.mpK] = x.checked; });
          try { await A.setNotifyPref(APP, patch); A.toast('알림 설정을 저장했습니다'); }
          catch (e) { cb.checked = !cb.checked; A.toast(e.message || '저장하지 못했습니다'); }
        }));
      } catch (e) {
        if (host.contains(box)) box.textContent = '알림 설정을 불러오지 못했습니다.';
      }
    }

    function bindTabs() {
    host.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      if (S.tab === b.dataset.tab) return;
      S.tab = b.dataset.tab; S.shown = PAGE;
      host.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      paintList();
    }));
  }

  function renameInline() {
    const btn = host.querySelector('[data-rename]');
    const vl = host.querySelector('[data-name]');
    if (!btn || !vl) return;
    const cur = (A.user && A.user.name) || '';
    const inp = document.createElement('input');
    inp.type = 'text'; inp.maxLength = 30; inp.value = cur;
    inp.setAttribute('aria-label', '이름');
    inp.style.cssText = 'flex:1;min-width:0;height:36px;padding:0 10px;font:inherit;font-size:14px;font-weight:650;'
      + 'border:1px solid var(--mp-line);border-radius:8px;background:var(--mp-bg);color:var(--mp-ink)';
    vl.replaceWith(inp);
    const save = document.createElement('button');
    save.type = 'button'; save.className = 'act'; save.textContent = '저장';
    btn.replaceWith(save);
    inp.focus(); inp.select();
    const commit = async () => {
      const name = inp.value.trim();
      if (!name) { A.toast('이름을 입력해 주세요'); inp.focus(); return; }
      if (name === cur) { render(); return; }
      try { await A.updateProfile({ name }); A.toast('이름을 바꿨습니다'); render(); }
      catch (e) { A.toast(e.message || '저장하지 못했습니다'); }
    };
    save.addEventListener('click', commit);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') render(); });
  }

  /* ---------------------------------------------------------------- 자료 */
  async function fetchTab(tab) {
    if (S.cache[tab]) return S.cache[tab];
    let items = [];
    if (tab === 'likes') items = await A.myLikes({ app: APP, limit: 300 });
    else if (tab === 'views') items = await A.myViews({ app: APP, limit: 300 });
    else if (tab === 'comments') items = await A.comments({ app: APP, limit: 200 });
    else if (tab === 'prefs') items = await A.myPrefs({ app: APP, limit: 300 });
    /* 알림만은 SDK 기본값이 '렛츠허브=전체' 라서 여기서 서비스로 직접 좁혀 부른다 */
    else items = (await A.api('/me/notifications?limit=100&app=' + encodeURIComponent(APP))).items || [];
    /* 서버가 앱으로 걸러 주지만, 응답에 다른 서비스가 섞여 오면 여기서도 한 번 더 막는다 */
    items = (items || []).filter((x) => !x.app || x.app === APP);
    S.cache[tab] = items;
    return items;
  }

  async function loadCounts() {
    if (S.counts) { paintCounts(); return; }
    try {
      const [l, v, c, p] = await Promise.all([fetchTab('likes'), fetchTab('views'), fetchTab('comments'), fetchTab('prefs')]);
      S.counts = { likes: l.length, views: v.length, comments: c.length, prefs: p.length };
    } catch (e) { S.counts = { likes: 0, views: 0, comments: 0, prefs: 0 }; }
    paintCounts();
  }

  function paintCounts() {
    const stats = host.querySelector('.mp-stats');
    if (stats) stats.outerHTML = statsBody();
    const tabs = host.querySelector('.mp-tabs');
    if (tabs) { tabs.outerHTML = tabsBody(); bindTabs();      }
  }

  /* 서비스 고유 블록 — 그 서비스의 API 만 쓴다 */
  const EXT = {
    /* 렛츠에셋 — 내 자산 기록(비공개 표 /me/assets)의 요약과 최근 항목 */
    asset: async function (box) {
      /* 게스트에게는 /me API 를 부르지 않는다(401 콘솔 오류 방지) — 로그인했을 때만 기록을 읽는다 */
      let items = [];
      if (A.token) {
        try { const j = await A.api('/me/assets'); items = (j.items || []); } catch (e) { items = []; }
      }
      const shown = items.slice(0, 4);
      const total = items.reduce((s, x) => s + (x.manual_value_krw || 0), 0);
      box.innerHTML = `<h2>내 자산 기록</h2>
        <div class="mp-extline"><b>${items.length ? won(total) : '—'}</b><span>${items.length ? `직접 입력한 평가액 · ${items.length}건` : (A.token ? '아직 기록한 자산이 없습니다' : '로그인하면 렛츠에셋의 내 자산 기록이 이 화면에 모입니다')}</span></div>
        ${shown.length ? `<ul class="mp-extlist">${shown.map((x) => `<li>
          <span class="n">${esc(x.name || x.symbol_or_code || '이름 없음')}</span>
          <span class="c">${esc(catName(x.category))}</span></li>`).join('')}</ul>` : ''}
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('#/me'))}">내 자산관리에서 전체 보기${svg('arrow')}</a></div>`;
    },
    /* 렛츠픽 — 브라우저 리소스 분석·영상 저장 도구: 최근 저장한 파일(이 브라우저)과 확장 버전 */
    pick: async function (box) {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem('pick:saved') || '[]'); } catch (e) { saved = []; }
      if (!Array.isArray(saved)) saved = [];
      let ver = '';
      try {
        const r = await fetch(href('manifest.json'), { cache: 'no-store' });
        if (r.ok) ver = (await r.json()).version || '';
      } catch (e) { /* 버전을 못 읽어도 아래 안내는 보여 준다 */ }
      const fmtSize = (n) => n == null ? '' : n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
      const rows = saved.slice(0, 5).map((x) => {
        const at = typeof x.at === 'number' ? new Date(x.at).toISOString() : x.at;
        return `<li><span class="n">${esc(x.name || '이름 없음')}</span><span class="c">${esc(fmtSize(x.size))}${at ? ' · ' + esc(fmt(at)) : ''}</span></li>`;
      }).join('');
      box.innerHTML = `<h2>렛츠픽 브라우저 도구</h2>
        <div class="mp-extline"><b>${ver ? 'v' + esc(ver) : '—'}</b><span>${ver ? '현재 공개된 Chromium 확장 버전' : '확장 버전을 불러오지 못했습니다'}</span></div>
        ${rows ? `<ul class="mp-extlist">${rows}</ul>` : `<div class="mp-extline" style="margin-top:10px"><span>이 브라우저에서 영상 저장 도구로 저장한 파일 기록이 없습니다.</span></div>`}
        <p class="mp-extnote">확장(Alt+클릭)으로 찾은 파일은 원본 페이지에서 확인·저장하고, 영상 저장 기록은 이 기기에만 남습니다.</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('downloader.html'))}">영상 저장 도구 열기${svg('arrow')}</a><a href="${esc(href('./#install'))}">확장 설치 방법${svg('arrow')}</a></div>`;
    },
    /* 렛츠헤어 — 제이헤어 예약·스타일 서비스: 저장한 헤어스타일, 예약 안내, 선호 시술 메모 */
    hair: async function (box) {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem('lets_hair_saved_styles') || '[]'); } catch (e) { saved = []; }
      if (!Array.isArray(saved)) saved = [];
      let memo = '';
      try { memo = localStorage.getItem('lets_hair_memo') || ''; } catch (e) { memo = ''; }
      const rows = saved.slice(0, 6).map((x) => {
        const at = typeof x.at === 'number' ? new Date(x.at).toISOString() : x.at;
        const go = x.kind === 'catalog' ? 'catalog/' : 'studio.html';
        return `<li style="display:block"><a href="${esc(href(go))}" style="display:block;min-width:0"><span class="n" style="display:block;white-space:normal;overflow:visible;text-overflow:clip">${esc(x.label || '헤어스타일')}</span><span class="c" style="display:block;margin-top:2px;white-space:normal;line-height:1.45">${esc(x.meta || '')}${at ? ' · ' + esc(fmt(at)) : ''}</span></a></li>`;
      }).join('');
      box.innerHTML = `<h2>제이헤어 스타일 노트</h2>
        <div class="mp-extline"><b>${saved.length}개</b><span>저장한 헤어스타일</span></div>
        ${rows ? `<ul class="mp-extlist">${rows}</ul>` : `<div class="mp-extline" style="margin-top:10px"><span>아직 저장한 헤어스타일이 없습니다 — 스튜디오나 카탈로그에서 ‘이 스타일 저장’을 눌러 보세요.</span></div>`}
        <p class="mp-extnote">예약은 아래 예약 달력에서 날짜와 시간을 고르면 됩니다. 스타일을 저장해 두면 상담할 때 그대로 보여 줄 수 있습니다.</p>
        <label class="mp-extlabel" for="mpHairMemo">선호 시술 메모</label>
        <textarea id="mpHairMemo" class="mp-extmemo" rows="3" maxlength="300" placeholder="예: 옆머리는 자연스럽게, 앞머리는 시스루로">${esc(memo)}</textarea>
        <button type="button" class="mp-extbtn" data-hair-memo>메모 저장</button>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('./'))}">예약 달력 열기${svg('arrow')}</a><a href="${esc(href('studio.html'))}">360° 스타일 스튜디오${svg('arrow')}</a></div>`;
      const btn = box.querySelector('[data-hair-memo]');
      const ta = box.querySelector('#mpHairMemo');
      if (btn && ta) btn.addEventListener('click', () => {
        try { localStorage.setItem('lets_hair_memo', ta.value.slice(0, 300)); if (A.toast) A.toast('시술 메모를 이 기기에 저장했습니다'); } catch (e) { if (A.toast) A.toast('메모를 저장하지 못했습니다'); }
      });
    },
    /* 렛츠메트로 — 지하철·노선 서비스: 이 브라우저에 저장된 즐겨찾는 역·자주 가는 경로·최근 검색 */
    metro: async function (box) {
      const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
      const clean = (v) => typeof v === 'string' ? v.replace(/\s*\((내 위치|출발|도착|경유)\)/g, '').replace(/^내 위치\s*:\s*/, '').trim() : '';
      const favRaw = read('metro-favorites', []);
      const histRaw = read('metro-search-history', []);
      const patRaw = read('metro-commute-patterns', []);
      const favs = (Array.isArray(favRaw) ? favRaw : []).filter((x) => x && clean(x.name)).slice(0, 5);
      const hist = (Array.isArray(histRaw) ? histRaw : []).filter((x) => x && clean(x.name)).slice(0, 5);
      const pats = (Array.isArray(patRaw) ? patRaw : []).filter((x) => x && clean(x.start) && clean(x.destination));
      const cnt = {};
      pats.forEach((p) => { const k = clean(p.start) + '→' + clean(p.destination); cnt[k] = (cnt[k] || 0) + 1; });
      const routes = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).slice(0, 4).map((k) => { const p = k.split('→'); return { a: p[0], b: p[1], n: cnt[k] }; });
      const stHref = (name) => href('?station=' + encodeURIComponent(name));
      const item = (target, main, sub) => `<li><a href="${esc(target)}" style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px"><span class="n">${esc(main)}</span><span class="c">${esc(sub)}</span></a></li>`;
      box.innerHTML = `<h2>렛츠메트로 내 이동 기록</h2>
        <div class="mp-extline"><b>${favs.length ? favs.length + '곳' : '—'}</b><span>${favs.length ? '이 브라우저에 즐겨찾기한 역·정류장' : '아직 즐겨찾는 역이 없습니다 — 지도에서 역을 골라 즐겨찾기에 추가해 보세요.'}</span></div>
        ${favs.length ? `<ul class="mp-extlist">${favs.map((f) => { const n = clean(f.name); const c = f.type === 'bus' ? '버스 정류장' : (Array.isArray(f.lines) && f.lines.length ? f.lines.join(' · ') : '지하철역'); return item(f.type === 'bus' ? href('?to=' + encodeURIComponent(n)) : stHref(n), n, c); }).join('')}</ul>` : ''}
        ${routes.length ? `<span class="mp-extlabel">자주 가는 경로</span><ul class="mp-extlist">${routes.map((r) => item(href('?from=' + encodeURIComponent(r.a) + '&to=' + encodeURIComponent(r.b)), r.a + ' → ' + r.b, r.n + '회')).join('')}</ul>` : ''}
        ${hist.length ? `<span class="mp-extlabel">최근 검색</span><ul class="mp-extlist">${hist.map((h) => { const n = clean(h.name); return item(h.type === 'bus' ? href('?to=' + encodeURIComponent(n)) : stHref(n), n, h.type === 'bus' ? '버스' : '역'); }).join('')}</ul>` : ''}
        <p class="mp-extnote">즐겨찾기·최근 검색·자주 가는 경로는 이 브라우저에만 저장됩니다. 출퇴근 시간대 알림은 아래 알림 설정에서 렛츠메트로의 앱 안 알림·푸시를 켜서 받습니다.</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('./'))}">지도 홈 열기${svg('arrow')}</a></div>`;
    },
    /* 렛츠로 — 법률 서비스: 하트한 판례·최근 본 판례·분쟁 사례 요약 */
    law: async function (box) {
      let likes = [], views = [];
      /* 게스트에게는 /me API 를 부르지 않는다(401 콘솔 오류 방지) — 로그인했을 때만 기록을 읽는다 */
      if (A.token) {
        try { likes = await A.myLikes({ app: 'law', limit: 100 }); } catch (e) { likes = []; }
        try { views = await A.myViews({ app: 'law', limit: 100 }); } catch (e) { views = []; }
      }
      const L = (likes || []).filter((x) => x && (x.title || x.item_title));
      const V = (views || []).filter((x) => x && (x.title || x.item));
      const row = (x, kind) => {
        const t = x.title || x.item_title || x.item || '제목 없음';
        const u = x.target_url || '';
        const inner = `<span class="n">${esc(t)}</span><span class="c">${esc(kind)}</span>`;
        return `<li>${u ? `<a href="${esc(u)}" style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">${inner}</a>` : `<div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">${inner}</div>`}</li>`;
      };
      box.innerHTML = `<h2>렛츠로 내 법률 기록</h2>
        <div class="mp-extline"><b>${L.length + V.length ? (L.length + V.length) + '건' : '—'}</b><span>하트한 ${L.length}건 · 최근 본 ${V.length}건</span></div>
        ${L.length ? `<span class="mp-extlabel">관심 판례·법령</span><ul class="mp-extlist">${L.slice(0, 4).map((x) => row(x, '관심')).join('')}</ul>` : ''}
        ${V.length ? `<span class="mp-extlabel">최근 본 판례·법령</span><ul class="mp-extlist">${V.slice(0, 4).map((x) => row(x, '최근 본')).join('')}</ul>` : ''}
        ${!L.length && !V.length ? `<div class="mp-extline" style="margin-top:10px"><span>아직 기록이 없습니다 — 판례·법령을 보거나 하트를 누르면 여기에 쌓입니다.</span></div>` : ''}
        <p class="mp-extnote">진단비·지급거절 같은 분쟁 사례는 분쟁 화면에서 바로 찾아볼 수 있습니다.</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('disputes.html'))}">분쟁 사례 보기${svg('arrow')}</a><a href="${esc(href('cases.html'))}">판례 찾기${svg('arrow')}</a></div>`;
    },
    /* 렛츠인슈 — 보험 서비스: 비교에 담아 둔 상품·최근 본 약관·청구 판단 안내 */
    insu: async function (box) {
      const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
      const picked = read('insu.picked', []);
      const pickedArr = Array.isArray(picked) ? picked.filter(Boolean) : [];
      let pickedCat = '';
      try { pickedCat = localStorage.getItem('insu.pickedCat') || ''; } catch (e) { pickedCat = ''; }
      let likes = [], views = [];
      if (A.token) {
        try { likes = await A.myLikes({ app: 'insu', limit: 100 }); } catch (e) { likes = []; }
        try { views = await A.myViews({ app: 'insu', limit: 100 }); } catch (e) { views = []; }
      }
      const L = (likes || []).filter((x) => x && (x.title || x.item_title));
      const V = (views || []).filter((x) => x && (x.title || x.item));
      const row = (x, kind) => {
        const t = x.title || x.item_title || x.item || '제목 없음';
        const u = x.target_url || '';
        const inner = `<span class="n">${esc(t)}</span><span class="c">${esc(kind)}</span>`;
        return `<li>${u ? `<a href="${esc(u)}" style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">${inner}</a>` : `<div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">${inner}</div>`}</li>`;
      };
      box.innerHTML = `<h2>렛츠인슈 내 보험 기록</h2>
        <div class="mp-extline"><b>${pickedArr.length ? pickedArr.length + '개' : '—'}</b><span>${pickedArr.length ? '비교 바구니에 담아 둔 상품' : '아직 비교에 담아 둔 상품이 없습니다 — 상품에서 비교 담기를 눌러 보세요.'}</span></div>
        ${pickedArr.length ? `<p class="mp-extnote">보종: ${esc(pickedCat || '—')} · 담은 상품은 compare.html 의 비교 표에서 나란히 볼 수 있습니다.</p>` : ''}
        ${L.length ? `<span class="mp-extlabel">관심 상품·약관</span><ul class="mp-extlist">${L.slice(0, 4).map((x) => row(x, '관심')).join('')}</ul>` : ''}
        ${V.length ? `<span class="mp-extlabel">최근 본 약관·상품</span><ul class="mp-extlist">${V.slice(0, 4).map((x) => row(x, '최근 본')).join('')}</ul>` : ''}
        <p class="mp-extnote">청구는 청구 판단 화면에서 진단·수술·입원 내역을 넣으면 받을 수 있는 금액을 계산합니다.</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('compare.html'))}">비교 표 열기${svg('arrow')}</a><a href="${esc(href('claim.html'))}">청구 판단 열기${svg('arrow')}</a></div>`;
    },
    /* 렛츠캘린더 — 모임 달력 서비스: 이 브라우저에서 최근에 연 달력과 알림 채널 설정 */
    calendar: async function (box) {
      const CH = { chat: '모임 대화', comment: '댓글', memo: '메모', poll: '날짜 투표', schedule: '일정' };
      const TITLES = { cw: '모아엘가', kkot: '꽃잎반', jhair: '제이헤어' };
      let lastId = '';
      try { lastId = localStorage.getItem('gather_last_active_cal_id') || ''; } catch (e) { lastId = ''; }
      let chRaw = {};
      try { chRaw = JSON.parse(localStorage.getItem('gather_notify_channels_v1') || '{}') || {}; } catch (e) { chRaw = {}; }
      const ch = Object.assign({ chat: true, comment: true, memo: true, poll: true, schedule: true }, typeof chRaw === 'object' ? chRaw : {});
      const keys = Object.keys(CH);
      const onN = keys.filter((k) => ch[k] !== false).length;
      const offList = keys.filter((k) => ch[k] === false).map((k) => CH[k]);
      const ids = ['cw', 'kkot', 'jhair'];
      box.innerHTML = `<h2>렛츠캘린더 내 달력</h2>
        <div class="mp-extline"><b>${lastId ? esc(TITLES[lastId] || lastId) : '—'}</b><span>${lastId ? '이 브라우저에서 최근에 연 달력' : '아직 연 달력이 없습니다 — 아래에서 달력을 열어 보세요.'}</span></div>
        <span class="mp-extlabel">알림 항목 (${onN}/${keys.length} 켜짐)</span>
        <ul class="mp-extlist">${keys.map((k) => `<li><span class="n">${esc(CH[k])}</span><span class="c">${ch[k] !== false ? '켜짐' : '꺼짐'}</span></li>`).join('')}</ul>
        <p class="mp-extnote">알림 설정은 이 브라우저에 저장된 값입니다.${offList.length ? ' 꺼 둔 항목: ' + esc(offList.join(' · ')) + '.' : ''} 관심 일정·모임별 알림은 달력 안의 알림 설정에서 바꿀 수 있습니다.</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0">${ids.map((id) => `<a href="${esc(href('./?id=' + id))}">${esc(TITLES[id])}${svg('arrow')}</a>`).join('')}</div>`;
    },
    /* 렛츠미트 — 한우·삼겹살 100g 단가: 관심 품목·가격 알림 기준·최근 본 요약 */
    meat: async function (box) {
      const TH = { pork: 1700, beef: 7000 };
      let alerts = null;
      try { alerts = JSON.parse(localStorage.getItem('meat-price-alerts') || 'null'); } catch (e) { alerts = null; }
      let likes = [], views = [];
      /* 게스트에게는 /me API 를 부르지 않는다(401 콘솔 오류 방지) */
      if (A.token) {
        try { likes = await A.myLikes({ app: 'meat', limit: 100 }); } catch (e) { likes = []; }
        try { views = await A.myViews({ app: 'meat', limit: 100 }); } catch (e) { views = []; }
      }
      const L = (likes || []).filter((x) => x && (x.title || x.item_title));
      const V = (views || []).filter((x) => x && (x.title || x.item));
      const row = (x, kind) => {
        const t = x.title || x.item_title || x.item || '제목 없음';
        const u = x.target_url || '';
        const inner = `<span class="n">${esc(t)}</span><span class="c">${esc(kind)}</span>`;
        return `<li>${u ? `<a href="${esc(u)}" style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">${inner}</a>` : `<div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">${inner}</div>`}</li>`;
      };
      const won = (n) => Number(n).toLocaleString('ko-KR');
      const pork = Number(alerts && alerts.pork) || TH.pork;
      const beef = Number(alerts && alerts.beef) || TH.beef;
      box.innerHTML = `<h2>렛츠미트 가격 기록 노트</h2>
        <div class="mp-extline"><b>${alerts ? '이 기기 알림 켜짐' : '알림 꺼짐'}</b><span>가격 알림 기준 · 삼겹살 ${won(pork)}원 이하 · 한우 ${won(beef)}원 이하 (100g당)</span></div>
        <div class="mp-extline"><b>${L.length + V.length ? (L.length + V.length) + '건' : '—'}</b><span>관심 품목 ${L.length}건 · 최근 본 ${V.length}건</span></div>
        ${L.length ? `<span class="mp-extlabel">관심 품목</span><ul class="mp-extlist">${L.slice(0, 4).map((x) => row(x, '관심')).join('')}</ul>` : ''}
        ${V.length ? `<span class="mp-extlabel">최근 본 한우·삼겹살</span><ul class="mp-extlist">${V.slice(0, 4).map((x) => row(x, '최근 본')).join('')}</ul>` : ''}
        ${!L.length && !V.length ? `<div class="mp-extline" style="margin-top:10px"><span>아직 기록이 없습니다 — 가격 카드나 그래프를 보거나 하트를 누르면 여기에 쌓입니다.</span></div>` : ''}
        <p class="mp-extnote">가격 알림은 홈 상단 ‘알림 설정’에서 켭니다. 삼겹살 ${won(TH.pork)}원·한우 ${won(TH.beef)}원 이하로 내려오면 브라우저 알림으로 알려 드립니다.</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('./'))}">가격 추이 홈${svg('arrow')}</a></div>`;
    },
    /* 렛츠캠핑 — 찜한 캠핑장·내 캠핑 취향 조건·예약 오픈 알림 요약 */
    camp: async function (box) {
      const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
      const savedRaw = read('mc-saved', []);
      const saved = Array.isArray(savedRaw) ? savedRaw.map(String).filter(Boolean) : [];
      const taste = read('camp_my_taste', {}) || {};
      let likes = [];
      if (A.token) { try { likes = await A.myLikes({ app: 'camp', limit: 100 }); } catch (e) { likes = []; } }
      const L = (likes || []).filter((x) => x && (x.title || x.item_title));
      const T = { types: '숙박 유형', minSize: '사이트 크기', minWatts: '최소 전기 용량', fire: '장작·화로', tarp: '타프', privateFridge: '개별 냉장고', sharedFridge: '공용 냉장고', heaterRental: '난로 대여', sidePark: '텐트 옆 주차', crushedStone: '파쇄석', deckFloor: '데크', grassFloor: '잔디', rental: '장비 대여', pet: '반려견 동반', warmPool: '온수 풀', kidsPool: '키즈 풀', pool: '수영장', valley: '계곡', river: '강·호수', beach: '바다', horse: '승마', animal: '동물 체험', craft: '공예 체험', leisure: '수상 레저', sled: '썰매', tidal: '갯벌', fishing: '낚시', forestTrail: '숲 체험', harvest: '수확 체험', grow: '스마트팜', power: '전기' };
      const on = [];
      Object.keys(T).forEach((k) => {
        const v = taste[k];
        if (Array.isArray(v)) { if (v.length) on.push(T[k]); }
        else if (typeof v === 'number') { if (v > 0) on.push(T[k] + ' ' + v); }
        else if (v === true) on.push(T[k]);
      });
      const row = (x) => `<li><a href="${esc(x.target_url || href('./'))}" style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px"><span class="n">${esc(x.title || x.item_title || '캠핑장')}</span><span class="c">${esc(x.subtitle || (x.at ? fmt(x.at) : '찜한 캠핑장'))}</span></a></li>`;
      const names = L.slice(0, 5);
      box.innerHTML = `<h2>렛츠캠핑 내 캠핑 노트</h2>
        <div class="mp-extline"><b>${saved.length ? saved.length + '곳' : '—'}</b><span>${saved.length ? '이 기기에서 찜한 캠핑장' : '아직 찜한 캠핑장이 없습니다 — 캠핑장 카드의 하트를 눌러 보세요.'}</span></div>
        ${names.length ? `<ul class="mp-extlist">${names.map(row).join('')}</ul>` : ''}
        <div class="mp-extline"><b>${on.length ? on.length + '개' : '—'}</b><span>${on.length ? '내 캠핑 취향 조건' : '아직 정한 캠핑 취향 조건이 없습니다 — 내 취향 화면에서 골라 보세요.'}</span></div>
        ${on.length ? `<ul class="mp-extlist">${on.slice(0, 6).map((t) => `<li><span class="n">${esc(t)}</span><span class="c">관심 조건</span></li>`).join('')}</ul>` : ''}
        <p class="mp-extnote">찜과 취향은 이 브라우저에 저장되고 로그인하면 렛츠 계정 좋아요와 합쳐집니다. 찜한 캠핑장의 예약 오픈 일정은 ‘예약 오픈 알림’에서 캘린더(.ics)로 받을 수 있습니다.</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('./'))}">캠핑장 찾기${svg('arrow')}</a><a href="${esc(href('#/taste'))}">내 취향${svg('arrow')}</a><a href="${esc(href('#/alerts'))}">예약 오픈 알림${svg('arrow')}</a></div>`;
    },
    /* 렛츠뷰 — CCTV 지도: 즐겨찾기·최근 본 CCTV·최근 검색한 장소·4분할 추천 기준 */
    cctv: async function (box) {
      const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
      const favRaw = read('cctv_favorites_unified_v1', []);
      const favs = Array.isArray(favRaw) ? favRaw.map(String).filter(Boolean) : [];
      const recentRaw = read('cctv_recently_viewed_v1', []);
      const recent = (Array.isArray(recentRaw) ? recentRaw : []).filter((x) => x && x.name).slice(0, 5);
      const histRaw = read('cctv_search_history', []);
      const hist = (Array.isArray(histRaw) ? histRaw : []).filter((x) => x && x.name && x.name !== 'undefined').slice(0, 5);
      const bookRaw = read('cctv_bookmarks', []);
      const books = (Array.isArray(bookRaw) ? bookRaw : []).filter((x) => x && x.name && x.name !== 'undefined').slice(0, 5);
      let sortKey = '';
      try { sortKey = localStorage.getItem('cctv_quality_sort_mode') || ''; } catch (e) { sortKey = ''; }
      const SORT = { nearest: '가까운순', urban: '시내우선', traffic: '교통우선', stability: '안정우선' };
      let likes = [];
      if (A.token) { try { likes = await A.myLikes({ app: 'cctv', limit: 100 }); } catch (e) { likes = []; } }
      const L = (likes || []).filter((x) => x && (x.title || x.item_title)).slice(0, 5);
      const li = (name, sub, u) => `<li>${u ? `<a href="${esc(u)}" style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">` : `<div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;min-height:36px">`}<span class="n">${esc(name)}</span><span class="c">${esc(sub)}</span>${u ? '</a>' : '</div>'}</li>`;
      box.innerHTML = `<h2>렛츠 뷰 내 시청 기록</h2>
        <div class="mp-extline"><b>${favs.length ? favs.length + '개' : '—'}</b><span>${favs.length ? '즐겨찾기한 CCTV·세계 라이브' : '아직 즐겨찾기가 없습니다 — 영상의 별표를 눌러 모아 보세요.'}</span></div>
        ${L.length ? `<span class="mp-extlabel">계정 좋아요</span><ul class="mp-extlist">${L.map((x) => li(x.title || x.item_title, x.subtitle || (x.at ? fmt(x.at) : '좋아요'), x.target_url)).join('')}</ul>` : ''}
        ${recent.length ? `<span class="mp-extlabel">최근 본 CCTV</span><ul class="mp-extlist">${recent.map((x) => li(x.name, x.source || '최근 본', '')).join('')}</ul>` : ''}
        ${books.length ? `<span class="mp-extlabel">즐겨찾는 장소</span><ul class="mp-extlist">${books.map((x) => li(x.name, x.type || '장소', '')).join('')}</ul>` : ''}
        ${hist.length ? `<span class="mp-extlabel">최근 검색</span><ul class="mp-extlist">${hist.map((x) => li(x.name, x.type || '검색', '')).join('')}</ul>` : ''}
        ${!favs.length && !L.length && !recent.length && !books.length && !hist.length ? `<div class="mp-extline" style="margin-top:10px"><span>아직 기록이 없습니다 — CCTV를 보거나 장소를 검색하면 여기에 쌓입니다.</span></div>` : ''}
        <p class="mp-extnote">즐겨찾기·최근 검색은 이 브라우저(기기)에 저장된 값입니다.${sortKey ? ' 4분할 추천 기준: ' + esc(SORT[sortKey] || sortKey) + '.' : ''}</p>
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('./'))}">렛츠 뷰 열기${svg('arrow')}</a><a href="${esc(href('./?mode=saved'))}">저장한 장소와 영상${svg('arrow')}</a></div>`;
    },
    /* 렛츠뮤직 — 내 플레이리스트 */
    music: async function (box) {
      const lists = await A.myPlaylists();
      const mine = (lists || []).filter((x) => !x.app || x.app === APP);
      box.innerHTML = `<h2>내 플레이리스트</h2>
        ${mine.length ? `<ul class="mp-extlist">${mine.slice(0, 5).map((p) => `<li>
          <span class="n">${esc(p.name)}</span><span class="c">${p.count || 0}곡</span></li>`).join('')}</ul>`
          : `<div class="mp-extline"><b>—</b><span>아직 만든 플레이리스트가 없습니다</span></div>`}
        <div class="mp-quick" style="border:0;padding:12px 0 0"><a href="${esc(href('playlists.html'))}">플레이리스트 열기${svg('arrow')}</a></div>`;
    },
  };

  async function loadExt() {
    const box = host.querySelector('[data-ext]');
    if (!box || !CONF_APP.extra) return;
    const fn = EXT[CONF_APP.extra];
    if (!fn) return;
    try { await fn(box); } catch (e) { box.remove(); }
  }

  /* ---------------------------------------------------------------- 목록 그리기 */
  function rowHtml(kind, x) {
    const title = x.title || x.item_title || x.item || '제목 없음';
    const sub = x.subtitle || x.body || (Array.isArray(x.tags) ? x.tags.join(' · ') : '');
    const url = x.target_url || '';
    const img = x.image || x.image_url || '';
    const at = x.at || x.created_at || x.updated_at || x.viewed_at || '';
    /* 탭이 이미 무엇인지 말하므로 행마다 종류를 또 쓰지 않는다(취향만 추천/별로 구분) */
    const label = { pref_up: '추천해요', pref_down: '별로예요' }[kind] || '';
    const icon = { like: 'heart', view: 'clock', comment: 'note', pref_up: 'thumbUp', pref_down: 'thumbDown', alert: 'bell' }[kind] || 'clock';
    const del = kind === 'comment' && x.id ? `<button type="button" class="mp-del" data-cdel="${esc(x.id)}">지우기</button>`
      : kind === 'like' && x.item ? `<button type="button" class="mp-del" data-ldel="${esc(x.item)}">빼기</button>` : '';
    const inner = `<span class="mp-th">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : svg(icon)}</span>
      <span class="mp-tx">${label ? `<span class="mp-k">${label}</span>` : ''}<b>${esc(title)}</b>${sub ? `<span class="mp-sub">${esc(sub)}</span>` : ''}</span>
      <span class="mp-rt"><time>${fmt(at)}</time>${del}</span>`;
    return url ? `<li><a class="mp-row" href="${esc(url)}">${inner}</a></li>`
      : `<li><div class="mp-row">${inner}</div></li>`;
  }

  function emptyHtml(tab) {
    const t = {
      likes: ['좋아요한 콘텐츠가 없습니다', `${NAME}에서 ♥를 누르면 여기에 모입니다.`],
      views: ['최근 본 기록이 없습니다', `${NAME}을 쓰면 자동으로 쌓이고, 누르면 그 화면으로 갑니다.`],
      comments: ['남긴 메모가 없습니다', `${NAME}의 콘텐츠에 메모를 남기면 여기서 다시 봅니다.`],
      prefs: ['아직 취향을 배우는 중입니다', `👍 추천해요 · 👎 별로예요를 누르면 ${NAME}의 맞춤 추천이 좋아집니다.`],
      alerts: ['받은 알림이 없습니다', `${NAME}의 새 소식은 여기와 알림 벨에 모입니다.`],
    }[tab] || ['기록이 없습니다', ''];
    return `<div class="mp-empty"><b>${t[0]}</b><p>${t[1]}</p></div>`;
  }

  async function paintList() {
    const box = host.querySelector('[data-list]');
    if (!box) return;
    const cnt = host.querySelector('[data-count]');
    const tools = host.querySelector('[data-tools]');
    if (tools) tools.innerHTML = '';
    box.innerHTML = `<div class="mp-load">불러오는 중…</div>`;
    let items;
    try { items = await fetchTab(S.tab); }
    catch (e) {
      box.innerHTML = `<div class="mp-empty"><b>불러오지 못했습니다</b><p>${esc(e.message || '')}</p></div>`;
      return;
    }
    if (cnt) cnt.textContent = items.length ? `${items.length}건` : '';
    if (!items.length) { box.innerHTML = emptyHtml(S.tab); return; }

    const kind = S.tab === 'likes' ? 'like' : S.tab === 'views' ? 'view' : S.tab === 'comments' ? 'comment'
      : S.tab === 'prefs' ? 'pref' : 'alert';
    const rows = items.map((x) => {
      if (kind === 'comment') return rowHtml('comment', { title: x.title || x.item_title || x.item, body: x.body, target_url: x.target_url, at: x.updated_at || x.created_at, id: x.id, image: x.image_url });
      if (kind === 'alert') return rowHtml('alert', { title: x.title, subtitle: x.body, target_url: x.target_url, at: x.created_at, image: x.image_url });
      if (kind === 'pref') return rowHtml(x.value === -1 ? 'pref_down' : 'pref_up', x);
      return rowHtml(kind, x);
    });
    box.innerHTML = `<ul class="mp-list">${rows.slice(0, S.shown).join('')}</ul>`
      + (items.length > S.shown ? `<div class="mp-more"><button type="button" data-more>더 보기 (${items.length - S.shown})</button></div>` : '');
    const more = box.querySelector('[data-more]');
    if (more) more.addEventListener('click', () => { S.shown += PAGE; paintList(); });
    box.querySelectorAll('[data-cdel]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!(await A.confirm('이 메모를 지울까요?', { title: '메모 삭제', ok: '지우기', danger: true }))) return;
      try { await A.deleteComment(b.dataset.cdel); S.cache.comments = null; S.counts = null; loadCounts(); paintList(); } catch (ex) { A.toast(ex.message); }
    }));
    box.querySelectorAll('[data-ldel]').forEach((b) => b.addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      try {
        await A.setLike(b.dataset.ldel, false);
        S.cache.likes = null; S.counts = null; loadCounts(); paintList();
      } catch (ex) { A.toast(ex.message); }
    }));

    if (tools) {
      if (S.tab === 'views') tools.innerHTML = '<button type="button" data-clear>최근 본 지우기</button>';
      else if (S.tab === 'alerts') tools.innerHTML = '<button type="button" data-readall>모두 읽음</button>';
      const cl = tools.querySelector('[data-clear]');
      if (cl) cl.addEventListener('click', async () => {
        if (!(await A.confirm(`${NAME}의 최근 본 기록을 모두 지울까요? 좋아요·메모는 그대로 남습니다.`, { title: '기록 지우기', ok: '지우기', danger: true }))) return;
        try { await A.clearViews(false); S.cache.views = null; S.counts = null; loadCounts(); paintList(); A.toast('지웠습니다'); } catch (ex) { A.toast(ex.message); }
      });
      const ra = tools.querySelector('[data-readall]');
      if (ra) ra.addEventListener('click', async () => {
        try {
          /* 이 화면에 보이는(이 서비스의) 알림만 읽음으로 바꾼다 */
          const ids = (items || []).map((n) => n.id).filter(Boolean);
          if (ids.length) await A.markRead(ids);
          S.cache.alerts = null; paintList();
        } catch (ex) { A.toast(ex.message); }
      });
    }
  }

  /* ---------------------------------------------------------------- 숫자·이름 */
  function won(n) {
    if (!n) return '0원';
    if (n >= 1e8) return (n / 1e8).toFixed(n >= 1e9 ? 0 : 1).replace(/\.0$/, '') + '억원';
    if (n >= 1e4) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만원';
    return Math.round(n).toLocaleString('ko-KR') + '원';
  }
  const CAT = { stock: '주식', etf: 'ETF', fund: '펀드', crypto: '가상자산', realestate: '부동산', deposit: '예적금', pension: '연금', loan: '대출', debt: '부채', cash: '현금', etc: '기타' };
  const catName = (c) => CAT[c] || c || '기타';

  /* ---------------------------------------------------------------- 시작 */
  let lastBoot = 0;
  function boot() {
    /* init 은 'auth' 와 'ready' 를 잇달아 보낸다 — 두 번 그리지 않는다 */
    const now = Date.now();
    if (now - lastBoot < 120) return;
    lastBoot = now;
    S.cache = {}; S.counts = null; render();
  }
  A.on('ready', boot);
  A.on('auth', boot);
  if (A.ready) boot();
})();
