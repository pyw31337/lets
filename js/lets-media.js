/**
 * LetsMedia — 렛츠 패밀리 공용 미디어 풀 헬퍼 (LDS v5)
 *
 * 여러 서비스가 같은 로고·심볼·인물 사진을 각자 저장하지 않고 여기서 가져다 쓴다.
 * 도메인 원장(판례·약관·주문·시세·경력)은 각 서비스에 두고, 재사용 에셋만 풀에 있다.
 *
 *   <script src="https://pyw31337.github.io/lets/js/lets-media.js?v=5.10.0"></script>
 *   LetsMedia.brandSymbol('삼성화재')  // → …/assets/shared/brands/insurer-001/symbol.png
 *   LetsMedia.brandLogo('쿠팡')        // → …/assets/shared/brands/coupang/logo.png
 *   LetsMedia.personPhoto('Q76'|'버락 오바마')
 *   LetsMedia.platform('쿠팡')         // → <span class="lds-platform">…</span>
 *
 * ESM 으로도 쓸 수 있다:  import { LetsMedia } from '…/js/lets-media.js';
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof define === 'function' && define.amd) define([], function () { return api; });
  if (root) root.LetsMedia = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var BASE = 'https://pyw31337.github.io/lets';
  var INDEX_URL = BASE + '/data/shared_media_index.json';
  var PEOPLE_URL = BASE + '/data/shared_person_photos.json';
  var V = '?v=5.1.0';

  var indexPromise = null;
  var peoplePromise = null;
  var index = null;
  var people = null;

  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[()（）\[\]·.,\-_/]/g, '')
      .replace(/주식회사|\(주\)|㈜/g, '');
  }

  function loadIndex() {
    if (index) return Promise.resolve(index);
    if (!indexPromise) {
      indexPromise = fetch(INDEX_URL + V)
        .then(function (r) { if (!r.ok) throw new Error('index ' + r.status); return r.json(); })
        .then(function (j) {
          index = { byKey: j.brands || {}, byName: {} };
          Object.keys(index.byKey).forEach(function (key) {
            var b = index.byKey[key];
            index.byName[norm(b.name)] = key;
            (b.aliases || []).forEach(function (a) { index.byName[norm(a)] = key; });
            index.byName[norm(key)] = key;
          });
          return index;
        })
        .catch(function () { indexPromise = null; index = null; return null; });
    }
    return indexPromise;
  }

  /* 내장 별칭: 매니페스트 로드 전에도 가장 흔한 이름은 바로 해석한다. */
  var BUILTIN = {
    '쿠팡': 'coupang', 'coupang': 'coupang', '컬리': 'kurly', '마켓컬리': 'kurly',
    '지마켓': 'gmarket', 'g마켓': 'gmarket', 'gmarket': 'gmarket',
    'ssg': 'ssg', '쓱': 'ssg', '네이버': 'naver', 'naver': 'naver',
    '11번가': '11st', '11st': '11st', '롯데온': 'lotteon', 'lotteon': 'lotteon',
    '오늘의집': 'ohou', 'ohou': 'ohou', '다나와': 'danawa', '에누리': 'enuri',
    '옥션': 'auction', '알리': 'ali', '알리익스프레스': 'ali', '아마존': 'amazon',
    '뽐뿌': 'ppomppu', '클리앙': 'clien', '루리웹': 'ruliweb', '퀘이사존': 'quasarzone',
    '번개장터': 'bunjang', '중고나라': 'joongna', '딜바다': 'dilbada',
    '알구몬': 'algumon', '어미새': 'eomisae',
    '법제처': 'org-lawgo', '국가법령정보센터': 'org-lawgo', '법제처국가법령정보센터': 'org-lawgo', 'lawgokr': 'org-lawgo',
    '국회': 'org-assembly', '열린국회정보': 'org-assembly', '대한민국국회': 'org-assembly', 'openassemblygokr': 'org-assembly',
    '대법원': 'org-scourt', '법원': 'org-scourt', '양형위원회': 'org-scourt', '대법원양형위원회': 'org-scourt', 'scourtgokr': 'org-scourt',
    '헌법재판소': 'org-ccourt', '헌재': 'org-ccourt', 'ccourtgokr': 'org-ccourt',
    '금융감독원': 'org-fss', '금감원': 'org-fss', 'fss': 'org-fss',
    'dart': 'org-dart', '전자공시': 'org-dart', 'dart전자공시': 'org-dart', '전자공시시스템': 'org-dart', 'opendart': 'org-dart',
    '한국은행': 'org-bok', '한은': 'org-bok', 'bok': 'org-bok',
    '보험다모아': 'org-insmarket', '온라인보험슈퍼마켓': 'org-insmarket', '보험슈퍼마켓': 'org-insmarket',
    '생명보험협회': 'org-klia', '생보협회': 'org-klia', '생명보험협회공시실': 'org-klia',
    '손해보험협회': 'org-knia', '손보협회': 'org-knia', '손해보험협회공시실': 'org-knia'
  };

  function builtinKey(name) { return BUILTIN[norm(name)] || null; }

  function brandUrl(nameOrId, kind) {
    var k = builtinKey(nameOrId);
    if (k) return BASE + '/assets/shared/brands/' + k + '/' + kind + '.png' + V;
    return loadIndex().then(function (ix) {
      if (!ix) return null;
      var key = ix.byKey[nameOrId] ? nameOrId : ix.byName[norm(nameOrId)];
      var b = key && ix.byKey[key];
      return b && b[kind] ? b[kind] + V : null;
    });
  }

  function personPhoto(qidOrName) {
    if (!peoplePromise) {
      peoplePromise = fetch(PEOPLE_URL + V)
        .then(function (r) { if (!r.ok) throw new Error('people ' + r.status); return r.json(); })
        .then(function (j) {
          people = { byId: j.photos || {}, byName: {} };
          Object.keys(people.byId).forEach(function (id) {
            var p = people.byId[id];
            if (p && p.name) people.byName[norm(p.name)] = id;
          });
          return people;
        })
        .catch(function () { peoplePromise = null; people = null; return null; });
    }
    return peoplePromise.then(function (pp) {
      if (!pp) return null;
      var q = String(qidOrName || '');
      var id = pp.byId[q] ? q : pp.byName[norm(q)];
      if (!id && /^wd[-:]?Q/i.test(q)) {
        // QID 는 초상화 인덱스에 아직 없을 수 있다 → null (서비스가 이니셜 아바타)
        return null;
      }
      return id && pp.byId[id] ? pp.byId[id].url : null;
    });
  }

  /* 외부 플랫폼 이름 + 심볼 배지 (LDS §8). 심볼이 없으면 첫 글자 마크. */
  function platform(name, opts) {
    opts = opts || {};
    var cls = 'lds-platform' + (opts.small ? ' lds-platform--sm' : '');
    var key = builtinKey(name);
    var src = key ? BASE + '/assets/shared/brands/' + key + '/symbol.png' + V : '';
    var esc = String(name == null ? '' : name).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
    var mark = src
      ? '<img class="lds-platform__mark" src="' + src + '" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement(\'span\'),{className:\'lds-platform__mark lds-platform__mark--text\',textContent:\'' + esc.slice(0, 1) + '\'}))">'
      : '<span class="lds-platform__mark lds-platform__mark--text">' + esc.slice(0, 1) + '</span>';
    return '<span class="' + cls + '">' + mark + '<span class="lds-platform__name">' + esc + '</span></span>';
  }

  function preload(entries) {
    (entries || []).forEach(function (e) {
      var img = new Image();
      img.decoding = 'async';
      img.src = e;
    });
  }

  return {
    BASE: BASE,
    version: '5.1.0',
    brandSymbol: function (n) { return brandUrl(n, 'symbol'); },
    brandLogo: function (n) { return brandUrl(n, 'logo'); },
    personPhoto: personPhoto,
    platform: platform,
    preload: preload,
    loadIndex: loadIndex,
    normalize: norm
  };
});
