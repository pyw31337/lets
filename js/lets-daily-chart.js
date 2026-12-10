/* 렛츠 공통 — 누적 데이터 데일리 차트 (LDS §20)
 *
 * 누적되는 모든 데이터(수집 건수·색인·원장 등)를 총량 숫자만이 아니라
 * 일자별(KST) 추이선과 일일 증가량(+N) 막대로 함께 보여주는 공통 부품입니다.
 * 의존성 없음. SVG는 viewBox로 그려 390px~1440px 어디서도 가로 스크롤이 없습니다.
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
      var tip = p.date + ' · ' + num(p.count) + (opts.unit || '건') + (d == null ? '' : ' (' + signed(d) + ')');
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
      + '<path d="' + line + '" fill="none" stroke="' + COLOR.line + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>'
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
      var tip = p.date + ' · ' + num(p.count) + unit + (d == null ? ' · 비교 없음' : ' · ' + signed(d) + unit);
      return '<rect class="ldc-bar" data-date="' + esc(p.date) + '" data-count="' + p.count + '" data-delta="' + (d == null ? '' : d)
        + '" x="' + (xAt(i) - barW / 2).toFixed(1) + '" y="' + Math.min(y, barZero).toFixed(1)
        + '" width="' + barW.toFixed(1) + '" height="' + hgt.toFixed(1) + '" rx="2" fill="' + fill + '" opacity="' + (d == null ? .55 : 1) + '">'
        + '<title>' + esc(tip) + '</title></rect>';
    }).join('');

    var dots = rows.map(function (p, i) {
      var tip = p.date + ' · ' + num(p.count) + unit;
      return '<circle class="ldc-dot" data-date="' + esc(p.date) + '" data-count="' + p.count + '" data-delta="' + (typeof p.delta === 'number' ? p.delta : '')
        + '" cx="' + xAt(i).toFixed(1) + '" cy="' + yCount(p.count).toFixed(1) + '" r="' + (i === rows.length - 1 ? 4 : 2.6)
        + '" fill="' + (i === rows.length - 1 ? COLOR.line : '#fff') + '" stroke="' + COLOR.line + '" stroke-width="1.8"><title>' + esc(tip) + '</title></circle>';
    }).join('');

    var first = rows[0], last = rows[rows.length - 1];
    var label = (opts.label || '누적 데이터') + ' 일자별 추이. ' + first.date + ' ' + num(first.count) + unit + ' → '
      + last.date + ' ' + num(last.count) + unit + '. 막대는 일일 증가량입니다.';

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
      + '<path d="' + area + '" fill="' + COLOR.area + '"/>'
      + '<path d="' + line + '" fill="none" stroke="' + COLOR.line + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'
      + '<line x1="' + padL + '" y1="' + barZero + '" x2="' + (W - padR) + '" y2="' + barZero + '" stroke="' + COLOR.axis + '" stroke-width="1"/>'
      + '<line x1="' + padL + '" y1="' + (barTop - 4) + '" x2="' + (W - padR) + '" y2="' + (barTop - 4) + '" stroke="' + COLOR.grid + '" stroke-width="1" stroke-dasharray="3 4"/>'
      + dots + bars
      + '<text x="' + padL + '" y="' + (H - 4) + '" font-size="11" fill="' + COLOR.text + '">' + esc(first.date) + '</text>'
      + '<text x="' + (W - padR) + '" y="' + (H - 4) + '" text-anchor="end" font-size="11" fill="' + COLOR.text + '">' + esc(last.date) + '</text>'
      + '<text x="' + padL + '" y="' + (barTop + 8) + '" font-size="10.5" fill="' + COLOR.text + '">일일 증가량</text>'
      + '</svg>'
      + '<div class="ldc-read mono" aria-live="polite">' + esc(last.date + ' · ' + num(last.count) + unit
        + (lastDelta == null ? '' : ' · ' + signed(lastDelta) + unit)) + '</div>'
      + '</div>';
  }

  /* 탭·클릭한 막대/점의 값을 읽어 주는 리더 (모바일에는 hover가 없어서) */
  function bind(root) {
    var scope = root || document;
    scope.addEventListener('click', function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-date]') : null;
      if (!target) return;
      var box = target.closest('.ldc');
      if (!box) return;
      var unit = box.getAttribute('data-unit') || '건';
      var delta = target.getAttribute('data-delta');
      var read = box.querySelector('.ldc-read');
      if (read) {
        read.textContent = target.getAttribute('data-date') + ' · ' + num(Number(target.getAttribute('data-count'))) + unit
          + (delta === '' || delta == null ? '' : ' · ' + signed(Number(delta)) + unit);
      }
      Array.prototype.forEach.call(box.querySelectorAll('.ldc-bar, .ldc-dot'), function (b) {
        b.classList.toggle('is-picked', b === target);
      });
    });
  }

  global.LetsDailyChart = { chart: chart, spark: spark, bind: bind };
  if (typeof document !== 'undefined' && document.addEventListener) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { bind(document); });
    else bind(document);
  }
})(typeof window !== 'undefined' ? window : this);
