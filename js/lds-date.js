/* LDS §27 — 날짜·시각 표기 (의존성 없음, 한국 표준시 고정)
 *
 *   기본          2026.12.16 (화) 17:02:21
 *   시간 없음     2026.12.16 (화)
 *   축약          26.12.16 (화) 17:02:21      (시간 없음: 26.12.16 (화))
 *
 *   LdsDate.format(값, { time: true|false, short: true|false })
 *     값: Date · 밀리초 · ISO 문자열('2026-12-16T08:02:21Z') · 날짜만('2026-12-16') · 'YYYYMMDD'
 *     time 기본 true. 날짜만 들어온 값은 시간이 없으므로 time 을 주지 않아도 시간을 붙이지 않는다.
 *   LdsDate.dateOnly(값)  = format(값, {time:false})      LdsDate.short(값) = format(값, {short:true})
 *
 * 구분자는 마침표(.), 월·일은 두 자리, 요일은 괄호 안 한 글자, 시각은 24시간 HH:MM:SS.
 * 상대 시간('3분 전')은 이 규칙과 별개로 써도 되지만, 날짜가 그대로 보여야 하는 자리에는 이 표기를 쓴다.
 */
(function () {
  'use strict';
  if (window.LdsDate) return;
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var KST = 9 * 3600000;
  function p2(n) { return (n < 10 ? '0' : '') + n; }

  /* 값 → { y, m, d, H, M, S, dow, hasTime } (한국 시각). 해석할 수 없으면 null */
  function parts(v) {
    var ms, hasTime = true, m;
    if (v == null || v === '') return null;
    if (v instanceof Date) ms = v.getTime();
    else if (typeof v === 'number') ms = v < 1e11 ? v * 1000 : v;
    else {
      var s = String(v).trim();
      if ((m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})$/))) { ms = Date.UTC(+m[1], +m[2] - 1, +m[3]) - KST; hasTime = false; }
      else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(s)) ms = Date.parse(s.replace(' ', 'T') + '+09:00'); /* 시간대 없는 값은 한국 시각으로 본다 */
      else ms = Date.parse(s);
    }
    if (isNaN(ms)) return null;
    var k = new Date(ms + KST);
    return { y: k.getUTCFullYear(), m: k.getUTCMonth() + 1, d: k.getUTCDate(), H: k.getUTCHours(), M: k.getUTCMinutes(), S: k.getUTCSeconds(), dow: k.getUTCDay(), hasTime: hasTime };
  }

  function format(v, o) {
    o = o || {};
    var t = parts(v); if (!t) return '';
    var yr = o.short ? p2(t.y % 100) : String(t.y);
    var out = yr + '.' + p2(t.m) + '.' + p2(t.d) + ' (' + DOW[t.dow] + ')';
    var withTime = o.time === undefined ? t.hasTime : !!o.time;
    if (withTime && t.hasTime) out += ' ' + p2(t.H) + ':' + p2(t.M) + ':' + p2(t.S);
    return out;
  }

  window.LdsDate = {
    format: format,
    dateOnly: function (v, o) { return format(v, Object.assign({}, o, { time: false })); },
    short: function (v, o) { return format(v, Object.assign({}, o, { short: true })); },
    parts: parts
  };
})();
