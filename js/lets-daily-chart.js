/* 렛츠 공통 — 누적 데이터 데일리 차트 (LDS §20)
 *
 * 누적되는 모든 데이터(수집 건수·색인·원장 등)를 총량 숫자만이 아니라
 * 일자별(KST) 추이선과 일일 증가량(+N) 막대로 함께 보여주는 공통 부품입니다.
 * 의존성 없음. SVG는 viewBox로 그려 390px~1440px 어디서도 가로 스크롤이 없습니다.
 *
 * 툴팁·애니메이션 (모범 패턴: meat 차트):
 *   - 막대/점에 마우스를 올리면 가장 가까운 날짜의 팝오버(날짜·누적값·전일 대비)가
 *     뜨고, 탭·클릭하면 팝오버가 고정된다. 팝오버는 pointer-events:none, 페이드 등장.
 *   - 라인 그리기, 막대 자라기, 점 확대 애니메이션. prefers-reduced-motion이면
 *     애니메이션을 끈다 (CSS: css/lets-design-system.css LDS §20).
 *   - 네이티브 <title> 툴팁은 커스텀 팝오버와 겹쳐 두 번 뜨지 않도록 차트에서는
 *     쓰지 않는다 (스파크라인은 그대로 <title> 유지). 키보드 포커스에도 팝오버가 뜬다.
 *
 * 사용:
 *   <script src="https://pyw31337.github.io/lets/js/lets-daily-chart.js"></script>
 *   el.innerHTML = LetsDailyChart.chart(points, { label: '보험 문서', unit: '건' });
 *
 * points: [{ date: '2026-12-09', count: 3721, delta: 80, gap_days: 1 }, ...]
 *   - date    : KST 기준 날짜
 *   - count   : 그날 관측한 누적 값 (추이선)
 *   - delta   : 직전 관측 대비 증가량 (막대). 첫 점은 null
 *   - gap_days: 직전 점과의 날짜 차이(선택). 2 이상이면 결측이 있었다는 표시에 씁니다.
 */
(function (global) {
  'use strict';

  /* LDS §20 차트 CSS — 이 부품은 의존성이 없어, 쓰는 페이지가 디자인 시스템 CSS를 안 불러와도
   * 툴팁·애니메이션이 동작하도록 필요한 규칙을 여기서 한 번만 넣는다.
   * (css/lets-design-system.css 의 .ldc 블록과 같은 내용이다. 그 파일을 불러오는 페이지는
   *  같은 규칙이 두 번 들어가지만 결과는 같다.) 2026-12-10 PR #52 의 수정을 옮긴 것. */
  (function ensureLdcCss() {
    if (typeof document === 'undefined' || document.querySelector('style[data-ldc-css]')) return;
    var css = [
      '.ldc{position:relative}',
      '.ldc-svg{display:block;width:100%;height:auto;overflow:visible}',
      '.ldc-tip{position:absolute;z-index:5;left:0;top:0;display:grid;gap:3px;max-width:min(240px,calc(100vw - 16px));padding:8px 11px;background:rgba(23,33,43,.94);color:#fff;border-radius:8px;box-shadow:0 8px 20px rgba(23,33,43,.18);font-size: 12px;line-height:1.45;pointer-events:none;white-space:nowrap;transform:var(--ldc-tt,translate(-50%,calc(-100% - 10px)));animation:ldc-tip-in .16s ease-out both}',
      '.ldc-tip[hidden]{display:none}',
      '.ldc-tip.is-left{--ldc-tt:translate(0,calc(-100% - 10px))}',
      '.ldc-tip.is-right{--ldc-tt:translate(-100%,calc(-100% - 10px))}',
      '.ldc-tip.is-below{--ldc-tt:translate(-50%,10px)}',
      '.ldc-tip.is-below.is-left{--ldc-tt:translate(0,10px)}',
      '.ldc-tip.is-below.is-right{--ldc-tt:translate(-100%,10px)}',
      '.ldc-tip.is-above{--ldc-tt:translate(-50%,calc(-100% - 10px))}',
      '.ldc-tip strong{font-weight:700}',
      '.ldc-tip span{color:#d6e0e9}',
      '@keyframes ldc-tip-in{from{opacity:0}to{opacity:1}}',
      '.ldc-line{stroke-dasharray:1;stroke-dashoffset:1;animation:ldc-draw .9s cubic-bezier(.22,.8,.28,1) forwards}',
      '.ldc-spark-line{stroke-dasharray:1;stroke-dashoffset:1;animation:ldc-draw .72s cubic-bezier(.22,.8,.28,1) forwards}',
      '@keyframes ldc-draw{to{stroke-dashoffset:0}}',
      '.ldc-area{animation:ldc-fade .6s ease .15s both}',
      '@keyframes ldc-fade{from{opacity:0}to{opacity:1}}',
      '.ldc-bar{transform-box:fill-box;transform-origin:50% 100%;animation:ldc-bar-grow .5s cubic-bezier(.22,.8,.28,1) both;cursor:pointer;transition:opacity .18s ease,filter .18s ease}',
      '.ldc-bar--down{transform-origin:50% 0}',
      '.ldc-bar:hover,.ldc-bar:focus{filter:brightness(.92);outline:none}',
      '.ldc-bar.is-picked{stroke:#0f172a;stroke-width:1.5}',
      '@keyframes ldc-bar-grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}',
      '.ldc-dot{cursor:pointer;animation:ldc-fade .35s ease both;transition:transform .16s ease;transform-box:fill-box;transform-origin:center}',
      '.ldc-dot:hover,.ldc-dot:focus,.ldc-dot.is-picked{transform:scale(1.6);outline:none}',
      '@media (prefers-reduced-motion:reduce){.ldc-line,.ldc-area,.ldc-spark-line,.ldc-bar,.ldc-dot,.ldc-tip{animation:none!important}.ldc-line,.ldc-spark-line{stroke-dashoffset:0}.ldc-bar,.ldc-dot{transition:none!important}}'
    ].join('\n');
    var st = document.createElement('style');
    st.setAttribute('data-ldc-css', '');
    st.textContent = css;
    document.head.appendChild(st);
  })();

  var COLOR = {
    line: '#1d4ed8',
    area: 'rgba(29,78,216,.10)',
    up: '#1d4ed8',
    down: '#c02626',
    zero: '#c6d0dd',
    grid: '#e9edf3',
    axis: '#d9e0ea',
    text: '#647082'
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function num(v) {
    return (typeof v === 'number' && isFinite(v)) ? v.toLocaleString('ko-KR') : '—';
  }

  function signed(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + v.toLocaleString('ko-KR');
  }

  function ldsDay(day) {
    var iso = String(day || '').slice(0, 10);
    var d = new Date(iso + 'T00:00:00+09:00');
    if (isNaN(d)) return String(day || '');
    return iso.slice(0, 4) + '.' + iso.slice(5, 7) + '.' + iso.slice(8, 10) + ' (' + ['일','월','화','수','목','금','토'][d.getDay()] + ')';
  }
  function shortDate(day) {
    return String(day || '').slice(5).replace('-', '.');
  }

  function clean(points) {
    return (points || []).filter(function (p) {
      return p && typeof p.count === 'number' && isFinite(p.count);
    });
  }

  /* 일일 증가량 막대 + 누적 추이선을 겹쳐 보여주는 작은 스파크라인 (행 안·표 안) */
  function spark(points, opts) {
    opts = opts || {};
    var rows = clean(points);
    if (rows.length < 2) return '';
    var w = opts.width || 84, h = opts.height || 26, gap = 1.5;
    var slot = (w - gap * (rows.length - 1)) / rows.length;
    var lineTop = 3, lineBottom = h - 3;        // 누적선 영역
    var counts = rows.map(function (p) { return p.count; });
    var lo = Math.min.apply(null, counts), hi = Math.max.apply(null, counts);
    if (hi === lo) hi = lo + 1;
    var maxAbs = 1;
    rows.forEach(function (p) { if (typeof p.delta === 'number') maxAbs = Math.max(maxAbs, Math.abs(p.delta)); });
    var xAt = function (i) { return i * (slot + gap) + slot / 2; };
    var yCount = function (v) { return lineTop + (1 - (v - lo) / (hi - lo)) * (lineBottom - lineTop); };
    var bars = rows.map(function (p, i) {
      var d = typeof p.delta === 'number' ? p.delta : null;
      var bh = d == null ? 0 : Math.max(d === 0 ? 0 : 1.4, Math.abs(d) / maxAbs * 4);
      var y = d != null && d < 0 ? lineBottom : lineBottom - bh;
      var fill = d == null || d === 0 ? COLOR.zero : d > 0 ? '#9dbcf8' : '#e3a3a3';
      var tip = ldsDay(p.date) + ' · ' + num(p.count) + (opts.unit || '건') + (d == null ? '' : ' (' + signed(d) + ')');
      return bh <= 0 ? '<rect x="' + (xAt(i) - slot / 2).toFixed(1) + '" y="' + (lineBottom - 1) + '" width="' + Math.max(1.2, slot).toFixed(1)
        + '" height="1" fill="' + fill + '"><title>' + esc(tip) + '</title></rect>'
        : '<rect x="' + (xAt(i) - slot / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(1.2, slot).toFixed(1)
        + '" height="' + bh.toFixed(1) + '" rx="1" fill="' + fill + '" opacity=".9"><title>' + esc(tip) + '</title></rect>';
    }).join('');
    var line = rows.map(function (p, i) { return (i ? 'L' : 'M') + xAt(i).toFixed(1) + ' ' + yCount(p.count).toFixed(1); }).join(' ');
    var area = line + ' L' + xAt(rows.length - 1).toFixed(1) + ' ' + lineBottom + ' L' + xAt(0).toFixed(1) + ' ' + lineBottom + ' Z';
    var lastDelta = rows[rows.length - 1].delta;
    var label = rows[0].date + ' → ' + rows[rows.length - 1].date + ' 누적 추이와 일일 증가량. 마지막 ' + signed(lastDelta) + (opts.unit || '건');
    return '<svg class="ldc-spark" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h
      + '" role="img" aria-label="' + esc(label) + '">'
      + '<path d="' + area + '" fill="rgba(29,78,216,.09)"/>'
      + '<path class="ldc-spark-line" pathLength="1" d="' + line + '" fill="none" stroke="' + COLOR.line + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>'
      + '<circle cx="' + xAt(rows.length - 1).toFixed(1) + '" cy="' + yCount(rows[rows.length - 1].count).toFixed(1) + '" r="2" fill="' + COLOR.line + '"/>'
      + bars + '</svg>';
  }

  /* 누적 추이선 + 일일 증가량 막대를 한 그림에 담은 데일리 차트 */
  function chart(points, opts) {
    opts = opts || {};
    var rows = clean(points);
    var unit = opts.unit || '건';
    if (rows.length < 2) {
      return '<div class="ldc-empty">추이를 쌓는 중입니다. 관측이 하루 더 쌓이면 일자별 차트가 그려집니다.</div>';
    }
    var W = 640, H = opts.height || 200;
    var padL = 8, padR = 8, padT = 14;
    var lineBottom = Math.round(H * 0.58);      // 누적선 영역 바닥
    var negMax = 14;                             // 감소 막대가 내려가는 최대 높이
    var barZero = H - 22 - negMax;               // 증가량 0 기준선
    var barTop = lineBottom + 8;                 // 증가량 영역 시작
    var slot = (W - padL - padR) / rows.length;
    var barW = Math.max(3, Math.min(26, slot * 0.62));

    var counts = rows.map(function (p) { return p.count; });
    var lo = Math.min.apply(null, counts), hi = Math.max.apply(null, counts);
    if (hi === lo) { lo -= 1; hi += 1; }   // 값이 변하지 않은 구간은 선을 가운데에 둔다
    var span = hi - lo;

    var deltas = rows.map(function (p) { return typeof p.delta === 'number' ? p.delta : null; })
      .filter(function (d) { return d != null; });
    var maxUp = Math.max.apply(null, deltas.filter(function (d) { return d > 0; }).concat([0]));
    var maxDown = Math.max.apply(null, deltas.filter(function (d) { return d < 0; }).map(Math.abs).concat([0]));
    var upSpan = Math.max(1, maxUp), downSpan = Math.max(1, maxDown);
    var barUpH = Math.max(10, barZero - barTop - 2);

    function xAt(i) { return padL + slot * i + slot / 2; }
    function yCount(v) { return padT + (1 - (v - lo) / span) * (lineBottom - padT); }
    function yDelta(d) {
      if (d == null) return barZero;
      if (d >= 0) return barZero - Math.max(d === 0 ? 1.6 : 2, d / upSpan * barUpH);
      return barZero + Math.max(2, Math.abs(d) / downSpan * negMax);
    }

    var line = rows.map(function (p, i) { return (i ? 'L' : 'M') + xAt(i).toFixed(1) + ' ' + yCount(p.count).toFixed(1); }).join(' ');
    var area = line + ' L' + xAt(rows.length - 1).toFixed(1) + ' ' + lineBottom + ' L' + xAt(0).toFixed(1) + ' ' + lineBottom + ' Z';

    var grid = '';
    for (var g = 0; g <= 2; g++) {
      var gy = padT + (lineBottom - padT) * g / 2;
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="' + COLOR.grid + '" stroke-width="1"/>';
    }

    var bars = rows.map(function (p, i) {
      var d = typeof p.delta === 'number' ? p.delta : null;
      var y = yDelta(d), hgt = Math.abs(y - barZero);
      var fill = d == null ? COLOR.zero : d > 0 ? COLOR.up : d < 0 ? COLOR.down : COLOR.zero;
      var dirCls = d == null || d === 0 ? '' : d > 0 ? ' ldc-bar--up' : ' ldc-bar--down';
      return '<rect class="ldc-bar' + dirCls + '" tabindex="0" data-date="' + esc(p.date) + '" data-count="' + p.count + '" data-delta="' + (d == null ? '' : d)
        + '" x="' + (xAt(i) - barW / 2).toFixed(1) + '" y="' + Math.min(y, barZero).toFixed(1)
        + '" width="' + barW.toFixed(1) + '" height="' + hgt.toFixed(1) + '" rx="2" fill="' + fill + '" opacity="' + (d == null ? .55 : 1) + '"'
        + ' style="animation-delay:' + Math.min(i * 16, 320) + 'ms"></rect>';
    }).join('');

    var dots = rows.map(function (p, i) {
      return '<circle class="ldc-dot" tabindex="0" data-date="' + esc(p.date) + '" data-count="' + p.count + '" data-delta="' + (typeof p.delta === 'number' ? p.delta : '')
        + '" cx="' + xAt(i).toFixed(1) + '" cy="' + yCount(p.count).toFixed(1) + '" r="' + (i === rows.length - 1 ? 4 : 2.6)
        + '" fill="' + (i === rows.length - 1 ? COLOR.line : '#fff') + '" stroke="' + COLOR.line + '" stroke-width="1.8"'
        + ' style="animation-delay:' + Math.min(i * 16, 320) + 'ms"></circle>';
    }).join('');

    var first = rows[0], last = rows[rows.length - 1];
    var barLabel = opts.barLabel || '일일 증가량';
    var label = (opts.label || '누적 데이터') + ' 일자별 추이. ' + first.date + ' ' + num(first.count) + unit + ' → '
      + last.date + ' ' + num(last.count) + unit + '. 막대는 ' + barLabel + '입니다.';

    var lastDelta = typeof last.delta === 'number' ? last.delta : null;
    var deltaWord = lastDelta == null ? '비교 없음'
      : (lastDelta > 0 ? '+' + num(lastDelta) : lastDelta < 0 ? num(lastDelta) : '0') + unit + ' '
        + ((last.gap_days || 1) === 1 ? '전일 대비' : '직전 관측(' + shortDate(rows[rows.length - 2].date) + ') 대비');
    var deltaCls = lastDelta == null ? 'flat' : lastDelta > 0 ? 'up' : lastDelta < 0 ? 'down' : 'flat';

    return '<div class="ldc" data-chart="1" data-unit="' + esc(unit) + '">'
      + '<div class="ldc-head"><span class="ldc-title">' + esc(opts.label || '누적 추이') + '</span>'
      + '<span class="ldc-now mono">' + num(last.count) + unit + ' <b class="ldc-delta ' + deltaCls + '">' + deltaWord + '</b></span></div>'
      + '<svg class="ldc-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '">'
      + grid
      + '<path class="ldc-area" d="' + area + '" fill="' + COLOR.area + '"/>'
      + '<path class="ldc-line" pathLength="1" d="' + line + '" fill="none" stroke="' + COLOR.line + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'
      + '<line x1="' + padL + '" y1="' + barZero + '" x2="' + (W - padR) + '" y2="' + barZero + '" stroke="' + COLOR.axis + '" stroke-width="1"/>'
      + '<line x1="' + padL + '" y1="' + (barTop - 4) + '" x2="' + (W - padR) + '" y2="' + (barTop - 4) + '" stroke="' + COLOR.grid + '" stroke-width="1" stroke-dasharray="3 4"/>'
      + dots + bars
      + '<text x="' + padL + '" y="' + (H - 4) + '" font-size="11" fill="' + COLOR.text + '">' + esc(first.date) + '</text>'
      + '<text x="' + (W - padR) + '" y="' + (H - 4) + '" text-anchor="end" font-size="11" fill="' + COLOR.text + '">' + esc(last.date) + '</text>'
      + '<text x="' + padL + '" y="' + (barTop + 8) + '" font-size="10.5" fill="' + COLOR.text + '">' + esc(barLabel) + '</text>'
      + '</svg>'
      + '<div class="ldc-tip" role="status" hidden></div>'
      + '<div class="ldc-read mono" aria-live="polite">' + esc(ldsDay(last.date) + ' · ' + num(last.count) + unit
        + (lastDelta == null ? '' : ' · ' + signed(lastDelta) + unit)) + '</div>'
      + '</div>';
  }

  /* 팝오버 배치 (meat tooltipPlacement와 같은 규칙): 가장자리에서는 안쪽으로,
   * 앵커가 위쪽에 가까우면 아래에 띄운다. 기본은 앵커 위 중앙. */
  function placement(ax, ay, width) {
    if (ax < 86) return 'left';
    if (ax > width - 86) return 'right';
    if (ay < 70) return 'below';
    return 'above';
  }

  /* 같은 날짜의 점(누적선 위) 위치를 .ldc 안 px 좌표로 바꾼다. 점이 없으면 막대 위쪽. */
  function anchorFor(box, target) {
    var svg = box.querySelector('.ldc-svg');
    var date = target.getAttribute('data-date');
    var dot = box.querySelector('.ldc-dot[data-date="' + date + '"]');
    var vx, vy;
    if (dot) {
      vx = parseFloat(dot.getAttribute('cx'));
      vy = parseFloat(dot.getAttribute('cy'));
    } else {
      var bar = target.tagName && target.tagName.toLowerCase() === 'rect'
        ? target : box.querySelector('.ldc-bar[data-date="' + date + '"]');
      vx = parseFloat(bar.getAttribute('x')) + parseFloat(bar.getAttribute('width')) / 2;
      vy = parseFloat(bar.getAttribute('y'));
    }
    var vb = (svg.getAttribute('viewBox') || '0 0 640 200').split(/\s+/);
    var svgRect = svg.getBoundingClientRect(), boxRect = box.getBoundingClientRect();
    return {
      x: (svgRect.left - boxRect.left) + vx * (svgRect.width / parseFloat(vb[2])),
      y: (svgRect.top - boxRect.top) + vy * (svgRect.height / parseFloat(vb[3]))
    };
  }

  /* 마우스 x에 가장 가까운 점 (svg 빈 곳에 올려도 가장 가까운 날짜를 보여준다) */
  function nearestDot(box, clientX) {
    var svg = box.querySelector('.ldc-svg');
    if (!svg) return null;
    var vb = (svg.getAttribute('viewBox') || '0 0 640 200').split(/\s+/);
    var rect = svg.getBoundingClientRect();
    var sx = (clientX - rect.left) / rect.width * parseFloat(vb[2]);
    var best = null, bestDist = Infinity;
    Array.prototype.forEach.call(box.querySelectorAll('.ldc-dot'), function (dot) {
      var dist = Math.abs(parseFloat(dot.getAttribute('cx')) - sx);
      if (dist < bestDist) { bestDist = dist; best = dot; }
    });
    return best;
  }

  function showTip(box, target, pinned) {
    var tip = box.querySelector('.ldc-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'ldc-tip';
      tip.setAttribute('role', 'status');
      box.appendChild(tip);
    }
    var unit = box.getAttribute('data-unit') || '건';
    var delta = target.getAttribute('data-delta');
    tip.innerHTML = '<strong>' + esc(ldsDay(target.getAttribute('data-date'))) + ' · '
      + num(Number(target.getAttribute('data-count'))) + esc(unit) + '</strong>'
      + '<span>' + (delta === '' || delta == null
        ? '비교 없음' : '전일 대비 ' + signed(Number(delta)) + esc(unit)) + '</span>';
    var anchor = anchorFor(box, target);
    var w = box.getBoundingClientRect().width;
    tip.classList.remove('is-left', 'is-right', 'is-below', 'is-above');
    tip.classList.add('is-' + placement(anchor.x, anchor.y, w));
    tip.style.left = anchor.x + 'px';
    tip.style.top = anchor.y + 'px';
    tip.hidden = false;
    box._ldcPinned = pinned ? target : null;
  }

  function hideTip(box, force) {
    if (!force && box._ldcPinned) return;
    var tip = box.querySelector('.ldc-tip');
    if (tip) tip.hidden = true;
    if (force) box._ldcPinned = null;
  }

  function clearPicked(box) {
    Array.prototype.forEach.call(box.querySelectorAll('.ldc-bar, .ldc-dot'), function (b) {
      b.classList.remove('is-picked');
    });
  }

  /* 탭·클릭한 막대/점의 값을 읽어 주는 리더 (모바일에는 hover가 없어서).
   * 호버 팝오버(마우스) + 탭 고정 팝오버(터치·클릭)도 여기서 처리한다.
   * 문서 단위 위임이라 chart()로 나중에 그려 넣은 차트에도 그대로 동작한다. */
  function bind(root) {
    var scope = root || document;
    if (scope._ldcBound) return;
    scope._ldcBound = true;

    /* 호버: 마우스만. svg 빈 곳에서는 가장 가까운 날짜를 보여준다. 고정된 팝오버가 있으면 건드리지 않는다. */
    scope.addEventListener('pointermove', function (ev) {
      if (ev.pointerType && ev.pointerType !== 'mouse') return;
      var el = ev.target;
      if (!el || !el.closest) return;
      var box = el.closest('.ldc');
      if (!box || !el.closest('svg') || box._ldcPinned) return;
      var target = el.closest('[data-date]') || nearestDot(box, ev.clientX);
      if (!target) { hideTip(box, false); return; }
      showTip(box, target, false);
    });

    /* 차트 밖으로 나가면 호버 팝오버를 닫는다 (고정된 것은 유지). */
    scope.addEventListener('mouseout', function (ev) {
      var el = ev.target;
      if (!el || !el.closest) return;
      var box = el.closest('.ldc');
      if (!box) return;
      var rel = ev.relatedTarget;
      if (rel && rel.closest && rel.closest('.ldc') === box) return;
      hideTip(box, false);
    });

    /* 클릭·탭: 읽기 라인 갱신 + 선택 표시 + 팝오버 고정 (같은 점을 다시 누르면 고정 해제).
     * 차트 밖 클릭은 고정된 팝오버를 닫는다. */
    scope.addEventListener('click', function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-date]') : null;
      if (!target) {
        Array.prototype.forEach.call(scope.querySelectorAll('.ldc'), function (box) {
          if (box._ldcPinned) { hideTip(box, true); clearPicked(box); }
        });
        return;
      }
      var box = target.closest('.ldc');
      if (!box) return;
      var unit = box.getAttribute('data-unit') || '건';
      var delta = target.getAttribute('data-delta');
      var read = box.querySelector('.ldc-read');
      if (read) {
        read.textContent = ldsDay(target.getAttribute('data-date')) + ' · ' + num(Number(target.getAttribute('data-count'))) + unit
          + (delta === '' || delta == null ? '' : ' · ' + signed(Number(delta)) + unit);
      }
      if (box._ldcPinned === target) {
        hideTip(box, true);
        clearPicked(box);
        return;
      }
      Array.prototype.forEach.call(box.querySelectorAll('.ldc-bar, .ldc-dot'), function (b) {
        b.classList.toggle('is-picked', b === target);
      });
      showTip(box, target, true);
    });

    /* 키보드: 포커스한 막대/점에 팝오버를 띄우고, Esc로 고정 팝오버를 닫는다. */
    scope.addEventListener('focusin', function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-date]') : null;
      if (!target) return;
      var box = target.closest('.ldc');
      if (!box || box._ldcPinned) return;
      showTip(box, target, false);
    });
    scope.addEventListener('focusout', function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-date]') : null;
      if (!target) return;
      var box = target.closest('.ldc');
      if (!box) return;
      var rel = ev.relatedTarget;
      if (rel && rel.closest && rel.closest('.ldc') === box) return;
      hideTip(box, false);
    });
    scope.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      Array.prototype.forEach.call(scope.querySelectorAll('.ldc'), function (box) {
        hideTip(box, true);
        clearPicked(box);
      });
    });
  }

  global.LetsDailyChart = { chart: chart, spark: spark, bind: bind };
  if (typeof document !== 'undefined' && document.addEventListener) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { bind(document); });
    else bind(document);
  }
})(typeof window !== 'undefined' ? window : this);
