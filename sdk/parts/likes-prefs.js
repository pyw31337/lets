  /* ------------------------------------------------------------ 좋아요 (♥ 하트)
     좋아요는 하트 하나뿐이다. 누르면 내 목록(마이페이지)에 모이는 스크랩이고,
     서버에는 bookmarks 에 남는다(/me/likes). 취향 학습과는 섞이지 않는다.
     모양: 기본 라인 하트(fill=none, stroke=currentColor) → 누르면 채운 하트(fill=currentColor) */
  let likesLoaded = false;
  async function loadLikes() {
    if (!A.token) return;
    try {
      const j = await api('/me/likes?scope=all&limit=2000');
      const next = {};
      (j.items || []).forEach((x) => { next[x.app + ':' + x.item] = x; });
      A.likes = next;
      likesLoaded = true;
      A.emit('likes', A.likes);
      document.dispatchEvent(new CustomEvent('lets:likes'));
    } catch (e) { /* 오프라인 */ }
  }
  A.likesLoaded = () => likesLoaded;
  A.isLiked = function (item, app) { return !!A.likes[rkey(item, app)]; };
  A.likeFor = function (item, app) { return A.likes[rkey(item, app)] || null; };
  A.likeCount = function () { return Object.keys(A.likes || {}).length; };
  A.setLike = async function (item, value, meta) {
    if (!A.token) { openPanel('login'); return null; }
    const key = rkey(item);
    const on = value === undefined ? !A.isLiked(item) : !!value;
    const before = A.likes[key];
    if (on) A.likes[key] = Object.assign({ app: A.app, item }, meta || {}, before || {});
    else delete A.likes[key];
    A.emit('likes', A.likes);
    document.dispatchEvent(new CustomEvent('lets:likes'));
    try {
      await api('/me/likes', { method: 'PUT', body: Object.assign({ app: A.app, item, value: on ? 1 : 0 }, meta || {}) });
    } catch (e) {
      if (before) A.likes[key] = before; else delete A.likes[key];
      A.emit('likes', A.likes);
      toast('좋아요를 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요');
      return null;
    }
    return on;
  };
  A.toggleLike = (item, meta) => A.setLike(item, undefined, meta);
  A.myLikes = async function (opts) {
    const q = new URLSearchParams({ limit: String((opts && opts.limit) || 40) });
    q.set('scope', opts && opts.all ? 'all' : 'app');
    if (!(opts && opts.all)) q.set('app', (opts && opts.app) || A.app);
    return (await api('/me/likes?' + q)).items || [];
  };
  A.clearLikes = async function (all) {
    await api('/me/likes' + (all ? '' : '?app=' + encodeURIComponent(A.app)), { method: 'DELETE' });
    await loadLikes();
  };

  /* ------------------------------------------------------------ 취향 표시 (👍 추천해요 · 👎 별로예요)
     하트와 별개다. 누른 기록은 '내 취향'을 배워 맞춤 추천에만 쓰고, 서버에는 tags 와 함께 reactions 에 남는다
     (/me/preferences). 값 1 = 추천해요, -1 = 별로예요, 0 = 취소. */
  let prefLoaded = false;
  async function loadPrefs() {
    if (!A.token) return;
    try {
      const j = await api('/me/preferences?scope=all&limit=2000');
      const next = {};
      (j.items || []).forEach((x) => {
        next[x.app + ':' + x.item] = { value: x.value, tags: x.tags || [], meta: x };
      });
      A.prefs = next;
      A.reactions = next;   // 옛 이름(서비스 코드 호환)
      prefLoaded = true;
      A.emit('prefs', A.prefs);
      document.dispatchEvent(new CustomEvent('lets:prefs'));
    } catch (e) { /* 오프라인 */ }
  }
  A.prefsLoaded = () => prefLoaded;
  A.prefValue = function (item, app) {
    const r = A.prefs[rkey(item, app)];
    return r ? r.value : 0;
  };
  A.prefFor = function (item, app) {
    const r = A.prefs[rkey(item, app)];
    return r ? r.meta || null : null;
  };
  A.setPref = async function (item, value, meta) {
    if (!A.token) { openPanel('login'); return null; }
    const key = rkey(item);
    const before = A.prefValue(item);
    const next = before === value ? 0 : value;
    const tags = tagsOf(meta && meta.tags);
    if (next === 0) delete A.prefs[key];
    else A.prefs[key] = { value: next, tags, meta: Object.assign({ app: A.app, item, tags }, meta || {}) };
    A.emit('prefs', A.prefs);
    document.dispatchEvent(new CustomEvent('lets:prefs'));
    try {
      const bodyTags = tags.length ? { tags } : {};
      await api('/me/preferences', { method: 'PUT', body: Object.assign({ app: A.app, item, value: next }, meta || {}, bodyTags) });
    } catch (e) {
      if (before === 0) delete A.prefs[key]; else A.prefs[key] = { value: before, tags: [], meta: { app: A.app, item } };
      A.emit('prefs', A.prefs);
      toast('취향을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요');
      return null;
    }
    return next;
  };
  A.prefer = (item, meta) => A.setPref(item, 1, meta);
  A.disprefer = (item, meta) => A.setPref(item, -1, meta);
  A.myPrefs = async function (opts) {
    const q = new URLSearchParams({ limit: String((opts && opts.limit) || 60) });
    q.set('scope', opts && opts.all ? 'all' : 'app');
    if (!(opts && opts.all)) q.set('app', (opts && opts.app) || A.app);
    return (await api('/me/preferences?' + q)).items || [];
  };

  /* ------------------------------------------------------------ 취향 계산
     태그(장르·분야·품목군·인물·키워드 …)마다 추천해요는 +1, 별로예요는 -1.5 로 합산한다.
     서버 요약(/me/taste)을 먼저 쓰고, 응답이 없으면 이 기기에 있는 기록으로 같은 식을 계산한다.
     서비스는 A.tasteScore(tags) / A.rankByTaste(list, {tags}) 로 추천 목록을 정렬하면 된다. */
  const tasteCache = {};
  A.taste = async function (app) {
    const key = app || A.app;
    if (tasteCache[key]) return tasteCache[key];
    try {
      const j = await api('/me/taste?app=' + encodeURIComponent(key));
      tasteCache[key] = j;
      return j;
    } catch (e) {
      return A.localTaste(key);
    }
  };
  A.tasteClear = function () { Object.keys(tasteCache).forEach((k) => delete tasteCache[k]); };
  A.localTaste = function (app) {
    const scope = app || A.app;
    const all = scope === 'all';
    const acc = {};
    let up = 0, down = 0, total = 0;
    Object.keys(A.prefs || {}).forEach((k) => {
      if (!all && k.indexOf(scope + ':') !== 0) return;
      const r = A.prefs[k];
      total++;
      const w = r.value === -1 ? -1.5 : 1;
      if (r.value === -1) down++; else up++;
      (r.tags || []).forEach((tag) => {
        const a = acc[tag] || (acc[tag] = { tag, score: 0, up: 0, down: 0 });
        a.score += w;
        if (w > 0) a.up++; else a.down++;
      });
    });
    const tags = Object.values(acc).sort((a, b) => b.score - a.score);
    const maxPos = tags.reduce((m, x) => Math.max(m, x.score), 0) || 1;
    const maxNeg = tags.reduce((m, x) => Math.min(m, x.score), 0) || -1;
    return {
      app: scope, up, down, total, local: true,
      tags: tags.map((x) => ({
        tag: x.tag, up: x.up, down: x.down,
        score: x.score,
        share: x.score > 0 ? x.score / maxPos : 0,
        avoid: x.score < 0 ? x.score / maxNeg : 0,
      })),
    };
  };
  /** 태그 하나(또는 목록)의 가중치 — 화면에서 즉시 쓰는 값 */
  A.tasteScore = function (tags, map) {
    const t = map || A.localTaste(A.app);
    const list = tagsOf(tags);
    if (!list.length) return 0;
    const by = {};
    (t.tags || []).forEach((x) => { by[x.tag] = x; });
    let sum = 0, hit = 0;
    list.forEach((tag) => { if (by[tag]) { sum += by[tag].score; hit++; } });
    return hit ? sum / Math.sqrt(list.length) : 0;
  };
  /** 취향에 맞는 순서로 정렬 — opts.tags(item) 이 그 콘텐츠의 취향 태그를 돌려준다 */
  A.rankByTaste = function (list, opts) {
    const o = opts || {};
    const map = o.taste || A.localTaste(o.app || A.app);
    const tagsFn = typeof o.tags === 'function' ? o.tags : () => [];
    const keyFn = typeof o.key === 'function' ? o.key : (x) => x;
    if (!map || !map.tags || !map.tags.length) return list.slice();
    const scored = list.map((x, i) => ({ x, i, s: A.tasteScore(tagsFn(x), map) }));
    scored.sort((a, b) => (b.s - a.s) || (a.i - b.i));
    return scored.map((r) => r.x);
  };

  /* ------------------------------------------------------------ 옛 이름 (서비스 코드 호환) */
  A.reactions = A.prefs;             // 반응 = 취향 표시
  A.setReaction = A.setPref;
  A.value = A.prefValue;
  A.reactionFor = A.prefFor;
  A.bookmarks = A.likes;             // 북마크 = 좋아요
  A.setBookmark = A.setLike;
  A.isBookmarked = A.isLiked;
  A.myBookmarks = A.myLikes;
