/* 렛츠 공용 — 기기(아이맥 · 맥미니) 데일리 작업 위젯
 *
 * 집 아이맥과 회사 맥미니가 하루에 어떤 작업을 몇 건 했는지(KST)를 두 기기로 나눠 보여 준다.
 * 데이터는 렛츠허브가 만드는 정적 파일 하나다 (scripts/build_machine_daily.py → data/machines/daily.json).
 *
 * 쓰기 — 한 줄이면 붙는다. 붙인 자리에 위젯이 그려진다.
 *   <div data-machines></div>                          허브: 두 기기 전체
 *   <div data-machines="insu"></div>                   서비스 관리: 그 서비스에서 한 작업만
 *
 * 옵션(선택)
 *   data-days="14"      차트 창(기본 14일)
 *   data-when="today"   오늘 작업만 보여 주기(기본: 오늘 + 일자별 접기)
 *
 * 부품: js/lets-daily-chart.js(LDS §20 · 없으면 불러온다), css/lds-info.css + js/lds-info.js(§21)
 * 의존성 없음. viewBox SVG라 390px~1440px 어디서도 가로 스크롤이 없다.
 */
(function (global) {
  'use strict';

  var BASE = 'https://pyw31337.github.io/lets/'; // design-guard: allow hub-link: shared data asset base
  var DATA_URL = (global.LETS_MACHINE_DATA_URL) || (BASE + 'data/machines/daily.json');
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var STATUS = {
    ok: { word: '성공', cls: 'ok' },
    failed: { word: '실패', cls: 'bad' },
    timeout: { word: '시간 초과', cls: 'bad' },
    error: { word: '오류', cls: 'bad' },
    expired: { word: '만료', cls: 'skip' },
    rejected: { word: '거부', cls: 'skip' },
    canceled: { word: '취소', cls: 'skip' }
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) {
    return (typeof v === 'number' && isFinite(v)) ? v.toLocaleString('ko-KR') : '—';
  }
  function dur(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return null;
    if (sec < 60) return Math.round(sec) + '초';
    var m = sec / 60;
    if (m < 60) return (m < 10 ? m.toFixed(1) : Math.round(m)) + '분';
    var h = Math.floor(m / 60);
    return h + '시간 ' + Math.round(m - h * 60) + '분';
  }
  function minutes(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return '0분';
    var m = sec / 60;
    if (m < 1) return Math.round(sec) + '초';
    if (m < 60) return (m < 10 ? m.toFixed(1) : Math.round(m)) + '분';
    return Math.round(m) + '분';
  }
  function dayLabel(date) {
    if (!date) return '';
    var d = new Date(date + 'T00:00:00+09:00');
    if (isNaN(d)) return date;
    return date.slice(0, 4) + '.' + date.slice(5, 7) + '.' + date.slice(8, 10) + ' (' + DOW[d.getDay()] + ')';
  }
  function fmtDay(date) {
    if (!date) return '';
    var d = new Date(String(date).slice(0, 10) + 'T00:00:00+09:00');
    if (isNaN(d)) return String(date);
    var iso = String(date).slice(0, 10);
    return iso.slice(0, 4) + '.' + iso.slice(5, 7) + '.' + iso.slice(8, 10) + ' (' + DOW[d.getDay()] + ')';
  }
  function statusOf(s) {
    return STATUS[s] || { word: s || '기록', cls: 'skip' };
  }
  function hoursAgo(iso) {
    if (!iso) return null;
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return null;
    return Math.round((Date.now() - t) / 36e5 * 10) / 10;
  }

  /* ---------- 공용 부품 불러오기 ---------- */
  function needCss(href, id) {
    if (document.getElementById(id)) return;
    var l = document.createElement('link');
    l.id = id; l.rel = 'stylesheet'; l.href = href;
    document.head.appendChild(l);
  }
  function needScript(src, marker, cb) {
    if (global[marker]) { cb(); return; }
    var found = document.querySelector('script[data-lmw-src="' + src + '"]');
    if (found) { found.addEventListener('load', cb); return; }
    var s = document.createElement('script');
    s.src = src; s.defer = true; s.setAttribute('data-lmw-src', src);
    s.addEventListener('load', cb);
    document.head.appendChild(s);
  }
  function ensureDeps(cb) {
    needCss(BASE + 'css/lds-info.css', 'lmw-lds-info-css');
    var left = 2;
    var done = function () { if (--left === 0) cb(); };
    needScript(BASE + 'js/lets-daily-chart.js?v=20261219a', 'LetsDailyChart', done);
    needScript(BASE + 'js/lds-info.js', 'LdsInfo', done);
  }

  /* ---------- 스타일 (LDS: 라이트 배경 · 구분선 · 여백 · 굵은 타이포, 박스 중첩 없음) ---------- */
  var CSS = ''
    + '.lmw{--lmw-ink:var(--ink,#0b1220);--lmw-body:var(--body,#414c5e);--lmw-mute:var(--mute,#5c6879);'
    + '--lmw-line:var(--line,#e9edf3);--lmw-line2:var(--line-2,#d9e0ea);--lmw-blue:#1d4ed8;'
    + '--lmw-red:var(--red,#c02626);--lmw-green:#0a7a54;--lmw-amber:#b45309;'
    + 'color:var(--lmw-body);font-variant-numeric:tabular-nums;line-height:1.5;text-align:left}'
    + '.lmw *{box-sizing:border-box}'
    + '.lmw-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;padding-bottom:12px;border-bottom:2px solid var(--lmw-ink)}'
    + '.lmw-title{font-size:19px;font-weight:800;letter-spacing:-.02em;color:var(--lmw-ink);display:flex;align-items:center;gap:7px;margin:0;white-space:nowrap}'
    + '.lmw-sub{font-size:13px;font-weight:600;color:var(--lmw-mute);letter-spacing:0;align-self:center;flex:none;white-space:nowrap}'
    + '.lmw-head-meta{margin-left:auto;font-size:13px;color:var(--lmw-mute);font-weight:600;flex:none}'
    + '.lmw-head-meta b{color:var(--lmw-ink);font-weight:800}'
    + '.lmw-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 40px}'
    + '.lmw-m{min-width:0;padding-top:22px}'
    + '.lmw-m + .lmw-m{border-left:1px solid var(--lmw-line);padding-left:40px}'
    + '.lmw-m-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}'
    + '.lmw-m-name{font-size:17px;font-weight:800;color:var(--lmw-ink);letter-spacing:-.02em;white-space:nowrap}'
    + '.lmw-m-spec{font-size:12px;font-weight:600;color:var(--lmw-mute);letter-spacing:0}'
    + '.lmw-dot{width:8px;height:8px;border-radius:50%;background:var(--lmw-line2);flex:none;display:inline-block}'
    + '.lmw-dot.on{background:var(--lmw-green)}.lmw-dot.off{background:var(--lmw-amber)}'
    + '.lmw-m-state{margin-left:auto;font-size:12px;font-weight:700;color:var(--lmw-mute);display:flex;align-items:center;gap:6px}'
    + '.lmw-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:16px 0 4px}'
    + '.lmw-kpis div{min-width:0}'
    + '.lmw-kpis b{display:block;font-size:23px;font-weight:800;color:var(--lmw-ink);letter-spacing:-.03em;line-height:1.25;white-space:nowrap}'
    + '.lmw-kpis b.is-bad{color:var(--lmw-red)}'
    + '.lmw-kpis span{display:block;font-size: 12px;font-weight:600;color:var(--lmw-mute);margin-top:2px}'
    + '.lmw-chart{margin:14px 0 2px;min-width:0}'
    + '.lmw-chart .ldc-head{border:0;padding:0 0 4px}'
    + '.lmw-chart .ldc-title{font-size:12.5px;font-weight:700;color:var(--lmw-mute)}'
    + '.lmw-chart .ldc{min-width:0}'
    + '.lmw-sect{font-size:12.5px;font-weight:700;color:var(--lmw-mute);letter-spacing:0;margin:18px 0 0;padding-top:14px;border-top:1px solid var(--lmw-line)}'
    + '.lmw-list{list-style:none;margin:6px 0 0;padding:0}'
    + '.lmw-list li{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content;gap:8px;align-items:baseline;padding:7px 0;border-bottom:1px solid var(--lmw-line);font-size:13px}'
    + '.lmw-list li:last-child{border-bottom:0}'
    + '.lmw-t{color:var(--lmw-mute);font-weight:600;font-size:12px;white-space:nowrap}'
    + '.lmw-note{color:var(--lmw-body);min-width:0;overflow-wrap:anywhere}'
    + '.lmw-note em{font-style:normal;font-weight:700;color:var(--lmw-ink);margin-right:6px}'
    + '.lmw-r{font-size:12px;color:var(--lmw-mute);white-space:nowrap;font-weight:600}'
    + '.lmw-r.is-bad{color:var(--lmw-red)}.lmw-r.is-skip{color:var(--lmw-mute)}.lmw-r.is-ok{color:var(--lmw-green)}'
    + '.lmw-days{margin-top:14px}'
    + '.lmw-days>details{border-top:1px solid var(--lmw-line)}'
    + '.lmw-days>details>summary,.lmw-day>summary{cursor:pointer;list-style:none;padding:11px 0;font-size:13px;font-weight:700;color:var(--lmw-ink);display:flex;align-items:baseline;gap:8px}'
    + '.lmw-days>details>summary::-webkit-details-marker,.lmw-day>summary::-webkit-details-marker{display:none}'
    + '.lmw-days>details>summary::after,.lmw-day>summary::after{content:"+";margin-left:auto;color:var(--lmw-mute);font-weight:700}'
    + '.lmw-days>details[open]>summary::after,.lmw-day[open]>summary::after{content:"−"}'
    + '.lmw-day{border-bottom:1px solid var(--lmw-line)}'
    + '.lmw-day>summary{padding:9px 0;font-size:12.5px}'
    + '.lmw-day-jobs{margin:0 0 10px}'
    + '.lmw-svc{font-size:12px;color:var(--lmw-mute);font-weight:600;margin-left:2px}'
    + '.lmw-empty{font-size:13px;color:var(--lmw-mute);padding:14px 0}'
    + '.lmw-msg{font-size:13px;color:var(--lmw-mute);padding:10px 0}'
    + '.lmw-svcrow{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--lmw-line);font-size:13px}'
    + '.lmw-svcrow:last-child{border-bottom:0}'
    + '.lmw-svcrow b{color:var(--lmw-ink)}'
    /* 데일리 차트(§20) — 서비스 관리 화면처럼 공용 CSS가 없는 곳에서도 그대로 보이게 */
    + '.lmw .ldc{position:relative;margin-top:4px}'
    + '.lmw .ldc-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:2px}'
    + '.lmw .ldc-title{font-size: 12px;font-weight:800;color:var(--lmw-ink);letter-spacing:-.01em}'
    + '.lmw .ldc-now{font-size: 12px;color:var(--lmw-mute);white-space:nowrap}'
    + '.lmw .ldc-delta{font-size: 12px;font-weight:800;border-radius:4px;padding:0 5px;margin-left:3px}'
    + '.lmw .ldc-delta.up{color:var(--lmw-green);background:#e7f6ef}'
    + '.lmw .ldc-delta.down{color:var(--lmw-red);background:#fdeeee}'
    + '.lmw .ldc-delta.flat{color:var(--lmw-mute);background:#f4f6f9}'
    + '.lmw .ldc-svg{display:block;width:100%;height:auto;overflow:visible}'
    + '.lmw .ldc-bar,.lmw .ldc-dot{cursor:pointer}'
    + '.lmw .ldc-bar:hover{opacity:.8!important}'
    + '.lmw .ldc-bar.is-picked{stroke:var(--lmw-ink);stroke-width:1.2;stroke-opacity:.55}'
    + '.lmw .ldc-read{font-size: 12px;color:var(--lmw-mute);margin-top:2px;min-height:14px}'
    + '.lmw .ldc-empty{font-size:12px;color:var(--lmw-mute);padding:10px 0}'
    + '.lmw .ldc-tip{position:absolute;z-index:30;background:#14161a;color:#f4f4f5;border-radius:8px;'
    + 'padding:7px 10px;font:500 12px/1.45 inherit;white-space:nowrap;pointer-events:none;'
    + 'box-shadow:0 12px 26px -14px rgba(0,0,0,.6);transform:translate(-50%,-100%)}'
    + '.lmw .ldc-tip strong{display:block;font-weight:800}'
    + '.lmw .ldc-tip span{color:#c8ced8}'
    + '.lmw .ldc-tip.is-below{transform:translate(-50%,0)}'
    + '.lmw .ldc-tip.is-left{transform:translate(-8%,-100%)}'
    + '.lmw .ldc-tip.is-right{transform:translate(-92%,-100%)}'
    + '@media (max-width:860px){.lmw-grid{grid-template-columns:1fr}'
    + '.lmw-m + .lmw-m{border-left:0;border-top:1px solid var(--lmw-line);padding-left:0;margin-top:22px}'
    + '.lmw-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}'
    + '@media (max-width:520px){.lmw-kpis b{font-size:18px;letter-spacing:-.04em}.lmw .ldc-svg text{display:none}.lmw-m-state{margin-left:0}.lmw-list li{grid-template-columns:max-content minmax(0,1fr);row-gap:2px}'
    + '.lmw-r{grid-column:2;font-size: 12px}}';

  function injectCss() {
    if (document.getElementById('lmw-css')) return;
    var st = document.createElement('style');
    st.id = 'lmw-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- 조각 ---------- */
  function jobLine(it, machineLabel, showMachine) {
    var s = statusOf(it.status);
    var d = dur(it.duration_s);
    var label = it.service_label || it.service || '';
    return '<li>'
      + '<span class="lmw-t">' + esc(it.time || '') + '</span>'
      + '<span class="lmw-note">' + (label ? '<em>' + esc(label) + '</em>' : '')
      + (showMachine && machineLabel ? '<em>' + esc(machineLabel) + '</em>' : '')
      + esc(it.note || '') + '</span>'
      + '<span class="lmw-r is-' + s.cls + '">' + esc(s.word) + (d ? ' · ' + esc(d) : '') + '</span>'
      + '</li>';
  }

  function svcSummary(services) {
    if (!services || !services.length) return '';
    return services.slice(0, 4).map(function (s) {
      return esc(s.label) + ' ' + num(s.jobs);
    }).join(' · ') + (services.length > 4 ? ' 외 ' + (services.length - 4) : '');
  }

  function machineBlock(meta, opts) {
    var todayKey = opts.todayKey;
    var days = (meta.days || []);
    var today = days.filter(function (d) { return d.date === todayKey; })[0] || null;
    var series = opts.series || (meta.series && (meta.series.points ? meta.series : meta.series.jobs)) || { points: [] };
    var state = meta.online ? 'on' : 'off';
    var stateWord = meta.online
      ? '가동 중' + (meta.status_checked_at ? ' · ' + Math.max(0, hoursAgo(meta.status_checked_at)) + '시간 전 보고' : '')
      : (meta.status_checked_at ? hoursAgo(meta.status_checked_at) + '시간째 보고 없음' : '상태 없음');
    var queue = meta.queue && meta.queue.pending_for_host;
    var jobs = today ? today.jobs : 0;
    var failed = today ? today.failed : 0;
    var total = meta.totals || {};

    var chart = '<div class="lmw-msg">추이를 쌓는 중입니다.</div>';
    if (global.LetsDailyChart && series && (series.points || []).length >= 2) {
      chart = global.LetsDailyChart.chart(series.points, {
        label: opts.service ? '이 서비스 일별 작업' : '일별 작업',
        barLabel: '전일 대비', unit: '건', height: 168
      });
    }

    var todayList = '';
    if (opts.items) {
      todayList = opts.items.length
        ? '<ul class="lmw-list">' + opts.items.map(function (it) { return jobLine(it); }).join('') + '</ul>'
        : '<div class="lmw-msg">이 기기에서 한 기록이 없습니다.</div>';
    } else if (today && today.items && today.items.length) {
      todayList = '<ul class="lmw-list">'
        + today.items.slice(0, opts.maxItems || 8).map(function (it) { return jobLine(it); }).join('')
        + '</ul>'
        + (today.items.length > (opts.maxItems || 8)
          ? '<div class="lmw-msg">외 ' + (today.items.length - (opts.maxItems || 8)) + '건은 아래 일자별 내역에 있습니다.</div>' : '');
    } else {
      todayList = '<div class="lmw-msg">오늘 실행한 작업이 없습니다.</div>';
    }

    var predays = opts.showDays === false
      ? [] : days.filter(function (d) { return d.date !== todayKey; });

    var dayBlocks = predays.map(function (d) {
      return '<details class="lmw-day"><summary><span>' + esc(dayLabel(d.date)) + '</span>'
        + '<span class="lmw-svc">' + num(d.jobs) + '건' + (d.failed ? ' · 실패 ' + d.failed : '') + '</span></summary>'
        + '<ul class="lmw-list lmw-day-jobs">'
        + (d.items || []).map(function (it) { return jobLine(it); }).join('') + '</ul></details>';
    }).join('');

    return '<article class="lmw-m">'
      + '<div class="lmw-m-top"><span class="lmw-m-name">' + esc(meta.label) + '</span>'
      + '<span class="lmw-m-spec">' + esc([meta.model, meta.os].filter(Boolean).join(' · ')) + '</span>'
      + '<span class="lmw-m-state"><span class="lmw-dot ' + state + '"></span>' + esc(stateWord) + '</span></div>'
      + '<div class="lmw-kpis">'
      + '<div><b>' + num(jobs) + '</b><span>오늘 작업</span></div>'
      + '<div><b class="' + (failed ? 'is-bad' : '') + '">' + num(failed) + '</b><span>실패</span></div>'
      + '<div><b>' + esc(minutes(today ? today.duration_s : 0)) + '</b><span>총 소요</span></div>'
      + '<div><b>' + (typeof queue === 'number' ? num(queue) : '—') + '</b><span>대기 작업</span></div>'
      + '</div>'
      + (total.jobs ? '<div class="lmw-msg" style="padding:2px 0 0">누적 ' + num(total.jobs) + '건 · 성공 '
        + num(total.ok) + ' · 실패 ' + num(total.failed) + (total.since ? ' · ' + esc(fmtDay(total.since)) + '부터' : '') + '</div>' : '')
      + '<div class="lmw-chart">' + chart + '</div>'
      + '<div class="lmw-sect">' + esc(opts.listTitle || ('오늘 한 일' + (opts.service ? ' · ' + opts.serviceLabel : ''))) + '</div>'
      + todayList
      + (dayBlocks ? '<div class="lmw-days"><details><summary>일자별 내역 · ' + (days.length) + '일</summary>' + dayBlocks + '</details></div>' : '')
      + '</article>';
  }

  /* 서비스 모드: 두 기기를 그 서비스 작업만으로 */
  function renderService(doc, el, opts) {
    var sid = opts.service;
    var svc = (doc.services || {})[sid];
    var todayKey = opts.todayKey;
    if (!svc) {
      el.innerHTML = '<div class="lmw"><div class="lmw-head"><h2 class="lmw-title">기기 작업</h2></div>'
        + '<div class="lmw-msg">이 서비스의 기기 작업 기록이 아직 없습니다.</div></div>';
      return;
    }
    var blocks = ['imac', 'macmini'].map(function (host) {
      var meta = (doc.machines || {})[host] || {};
      var sm = (svc.machines || {})[host] || {};
      var recent = (sm.recent && sm.recent.length)
        ? sm.recent
        : (svc.recent || []).filter(function (it) { return it.machine === host; });
      return machineBlock({
        label: meta.label || host, model: meta.model, os: meta.os, online: meta.online,
        status_checked_at: meta.status_checked_at, queue: meta.queue,
        totals: { jobs: sm.jobs, ok: sm.ok, failed: sm.failed, since: null },
        days: (sm.days || []).slice().reverse(),
        series: (svc.series || {})[host]
      }, {
        todayKey: todayKey, service: true, serviceLabel: svc.label, showDays: false, maxItems: 6,
        listTitle: '최근 작업 · ' + svc.label,
        items: recent.slice(0, 6).map(function (it) {
          var t = (it.at || '').slice(11, 16);
          if (it.date && it.date !== todayKey) t = fmtDay(it.date) + ' ' + t;
          return { time: t, note: it.note, status: it.status, duration_s: it.duration_s };
        })
      });
    }).join('');

    var todayJobs = 0;
    ['imac', 'macmini'].forEach(function (h) {
      var sm = (svc.machines || {})[h] || {};
      var d = (sm.days || []).filter(function (x) { return x.date === todayKey; })[0];
      if (d) todayJobs += d.jobs;
    });
    el.innerHTML = '<div class="lmw">'
      + '<div class="lmw-head"><h2 class="lmw-title">' + esc(opts.title || '기기 작업') + '</h2>'
      + '<span class="lmw-sub">' + esc(svc.label) + '</span>'
      + info('두 맥(집 아이맥·회사 맥미니)이 90초마다 저장소의 작업 큐를 확인해 실행한 결과 중 이 서비스 작업만 모았습니다. 목록은 이 서비스의 최근 작업까지입니다. 상시 수집은 각 맥의 LaunchAgent가 따로 돌립니다.')
      + '<span class="lmw-head-meta">오늘 <b>' + num(todayJobs) + '건</b> · 누적 <b>' + num(svc.jobs) + '건</b></span></div>'
      + '<div class="lmw-grid">' + blocks + '</div></div>';
  }

  function renderAll(doc, el, opts) {
    var ctx = (doc.machines || {});
    var today = (doc.summary || {}).today || {};
    var blocks = ['imac', 'macmini'].map(function (host) {
      var m = ctx[host] || {};
      return machineBlock(m, { todayKey: opts.todayKey, maxItems: 8 });
    }).join('');
    var yest = (doc.summary || {}).yesterday || {};
    el.innerHTML = '<div class="lmw">'
      + '<div class="lmw-head"><h2 class="lmw-title">기기 작업</h2>'
      + info('두 맥이 90초마다 저장소의 작업 큐를 확인해 실행한 결과입니다. 건수는 실행된 작업 수, 소요는 명령 실행 시간입니다. 상시 수집은 각 맥의 LaunchAgent가 따로 돌립니다.')
      + '<span class="lmw-head-meta">오늘 <b>' + num(today.jobs || 0) + '건</b> · 전일 <b>'
      + num(yest.jobs || 0) + '건</b></span></div>'
      + '<div class="lmw-grid">' + blocks + '</div></div>';
  }

  function info(text) {
    return '<button type="button" class="lds-info" data-info="' + esc(text) + '" aria-label="기준 보기"></button>';
  }

  function todayKst() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date());
    var get = function (t) { return (p.find(function (x) { return x.type === t; }) || {}).value; };
    return get('year') + '-' + get('month') + '-' + get('day');
  }

  function mount(el) {
    if (el.getAttribute('data-lmw-mounted')) return;
    el.setAttribute('data-lmw-mounted', '1');
    var opts = {
      service: el.getAttribute('data-machines') || '',
      title: el.getAttribute('data-title') || '기기 작업',
      todayKey: todayKst()
    };
    el.innerHTML = '<div class="lmw"><div class="lmw-msg">두 맥의 작업 기록을 불러오는 중입니다…</div></div>';
    injectCss();
    ensureDeps(function () {
      fetch(DATA_URL + '?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (doc) {
          if (opts.service) renderService(doc, el, opts);
          else renderAll(doc, el, opts);
        })
        .catch(function () {
          el.innerHTML = '<div class="lmw"><div class="lmw-head"><h2 class="lmw-title">기기 작업</h2></div>'
            + '<div class="lmw-msg">기기 작업 기록을 불러오지 못했습니다.</div></div>';
        });
    });
  }

  function mountAll() {
    var nodes = document.querySelectorAll('[data-machines]:not([data-lmw-mounted])');
    Array.prototype.forEach.call(nodes, function (el) {
      mount(el);
    });
  }

  /* 서비스 관리 화면처럼 붙일 자리가 없는 페이지: 본문(.app) 아래에 한 번만 만들고 그린다. */
  function mountSection(serviceId, opts) {
    opts = opts || {};
    injectCss();
    var host = document.getElementById('letsMachineWork');
    if (!host) {
      host = document.createElement('section');
      host.id = 'letsMachineWork';
      host.className = 'lets-machine-work';
      var shell = document.querySelector('.app .shell') || document.querySelector('.shell');
      if (shell) {
        /* 2단(왼쪽 메뉴 + 본문) 그리드 아래에 한 줄로 펼친다. 메뉴·본문은 그대로 둔다. */
        host.style.cssText = 'grid-column:1/-1;margin:0;padding:34px 0 0;border-top:1px solid var(--line,#e5e7ec)';
        shell.appendChild(host);
      } else {
        host.style.cssText = 'max-width:1120px;margin:30px auto 56px;padding:0 24px;clear:both';
        (document.querySelector('.app') || document.body).insertAdjacentElement('afterend', host);
        if (window.matchMedia && window.matchMedia('(max-width:640px)').matches) host.style.padding = '0 16px';
      }
    }
    if (serviceId) host.setAttribute('data-machines', serviceId);
    else host.setAttribute('data-machines', '');
    if (opts.title) host.setAttribute('data-title', opts.title);
    mount(host);
  }

  global.LetsMachineWidget = { mount: mount, mountAll: mountAll, mountSection: mountSection, dataUrl: DATA_URL };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
})(typeof window !== 'undefined' ? window : this);
