#!/usr/bin/env python3
"""렛츠 서비스별 search-index.json 생성기.

각 서비스의 실제 데이터에서 제목·설명·링크를 뽑아 서비스 루트의
search-index.json 을 만든다. SDK(lets-auth.js)의 공통 검색 창이 이 파일을 읽는다.

    python3 scripts/build-search-index.py <app> [<app> ...]

데이터가 저장소에 없거나 생성물인 서비스는 라이브 Pages 의 공개 데이터를 읽어
색인을 만든다(해당 서비스가 공개한 데이터만 사용).
"""
import gzip
import json
import os
import re
import sys
import urllib.request

REPOS = os.environ.get('LETS_REPOS', '/workspace/repos')
LIVE = os.environ.get('LETS_LIVE', 'https://pyw31337.github.io')
CAP = 12000  # 서비스당 최대 항목


def load(path):
    if path.endswith('.gz'):
        with gzip.open(path, 'rt', encoding='utf-8') as f:
            return json.load(f)
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def remote(path):
    req = urllib.request.Request(path, headers={'User-Agent': 'lets-search-index/1'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


def write(app, label, items, count=None, note=None):
    seen = set()
    out = []
    for it in items:
        key = (it.get('t'), it.get('u'))
        if not it.get('t') or not it.get('u') or key in seen:
            continue
        seen.add(key)
        row = {'t': str(it['t'])[:120], 'u': it['u']}
        if it.get('d'):
            row['d'] = str(it['d'])[:160]
        if it.get('k'):
            row['k'] = str(it['k'])[:160]
        out.append(row)
        if len(out) >= CAP:
            break
    doc = {'app': app, 'label': label, 'updated': '2026-12-08', 'count': count or len(out), 'items': out}
    if note:
        doc['note'] = note
    dest = os.path.join(REPOS, app, 'search-index.json')
    if app in ('culture', 'meat'):      # Next/Vite 빌드가 public → 배포 루트로 복사
        dest = os.path.join(REPOS, 'culture4' if app == 'culture' else app, 'public', 'search-index.json')
    if app == 'calendar':
        dest = os.path.join(REPOS, 'calendar-migrate', 'public', 'search-index.json')
    if app == 'metro':
        dest = os.path.join(REPOS, 'metro', 'public', 'search-index.json')
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{app}: {len(out)} items, {os.path.getsize(dest)/1024:.0f}KB -> {dest}')


# ────────────────────────────────────────────────────────── 서비스별
def insu():
    d = load(f'{REPOS}/insu/data/site/list/all.json')
    items = [{'t': p['n'], 'd': ' · '.join(x for x in [p.get('in'), p.get('st'), ('판매 ' + p['d']) if p.get('d') else ''] if x),
              'u': 'product.html?k=' + p['k'], 'k': p.get('in', '')} for p in d]
    write('insu', '보험 상품', items, count=len(d))


def music():
    d = load(f'{REPOS}/music/data/playable_catalog.json.gz')
    tracks = d.get('tracks', [])
    ko = {}
    try:
        cur = load(f'{REPOS}/music/data/curation.json')
        ko = cur.get('tracks') or {}
    except Exception:
        pass
    KO = {'Chopin': '쇼팽', 'Beethoven': '베토벤', 'Rachmaninoff': '라흐마니노프', 'Verdi': '베르디',
          'Puccini': '푸치니', 'Mozart': '모차르트', 'Bach': '바흐', 'Debussy': '드뷔시', 'Schubert': '슈베르트',
          'Tchaikovsky': '차이콥스키', 'Brahms': '브람스', 'Liszt': '리스트', 'Handel': '헨델', 'Gounod': '구노',
          'Stokowski': '스토코프스키', 'Irving Berlin': '어빙 벌린', 'W.C. Handy': '핸디', 'Verdi': '베르디'}
    def ko_of(name):
        return next((v for k, v in KO.items() if k.lower() in (name or '').lower()), '')
    items = []
    for t in tracks:
        c = ko.get(t.get('id')) or {}
        who = c.get('composerKo') or t.get('composer') or t.get('artist') or ''
        meta = ' · '.join(x for x in [who, str(t.get('year') or ''), t.get('genreKo') or ''] if x)
        kk = ' '.join(x for x in [t.get('composer') or '', c.get('composerKo') or ko_of(t.get('composer')), c.get('titleKo') or '', c.get('instr') or ''] if x)
        items.append({'t': c.get('titleKo') or t.get('title'), 'd': meta, 'u': 'player.html?id=' + t['id'], 'k': kk})
    write('music', '곡', items, count=len(tracks))


def cart():
    d = load(f'{REPOS}/cart/data/catalog.json')
    items = []
    for p in d.get('products', []):
        price = p.get('price')
        meta = ' · '.join(x for x in [p.get('brand'), p.get('group'), (f"{price:,}원" if isinstance(price, (int, float)) else '')] if x)
        items.append({'t': p.get('name'), 'd': meta, 'u': '?q=' + urllib.parse.quote(p.get('name') or ''), 'k': p.get('category', '')})
    write('cart', '상품', items, count=len(items))


def hair():
    d = load(f'{REPOS}/hair/data/salons_live.json')
    items = [{'t': s['name'], 'd': ' · '.join(x for x in [s.get('region'), s.get('road_address'), s.get('phone')] if x),
              'u': s.get('place_url') or 'https://map.kakao.com/link/search/' + urllib.parse.quote(s['name']),
              'k': s.get('category', '')} for s in d.get('salons', [])]
    write('hair', '미용실', items, count=len(items))


def cctv():
    d = load(f'{REPOS}/cctv/data/cctv_core.json')
    items = []
    for c in d:
        items.append({'t': c.get('name'), 'd': c.get('source', '') + ' CCTV', 'u': '?q=' + urllib.parse.quote(c.get('name') or ''), 'k': ''})
    write('cctv', 'CCTV', items, count=len(d))


def meat():
    d = load(f'{REPOS}/meat/data/integrated_meat_analytics.json')
    items = []
    for p in d.get('products', []):
        price = p.get('latest_100g_krw')
        items.append({'t': p.get('name'), 'd': ' · '.join(x for x in [p.get('category'), (f"100g {int(price):,}원" if price else '')] if x),
                      'u': '?q=' + urllib.parse.quote(p.get('name') or ''), 'k': p.get('kamis_match', '')})
    write('meat', '부위·상품', items, count=len(items))


def law():
    items = []
    # 법령 — statutes.html?law=<id> (id 는 국가법령정보센터 법령ID)
    try:
        st = load(f'{REPOS}/law/data/archive/statutes.json')
        for r in st:
            items.append({'t': r[1], 'd': '법령 · ' + (r[5] or ''), 'u': 'statutes.html?law=' + urllib.parse.quote(str(r[0])), 'k': '법령 법률 ' + str(r[0])})
    except Exception:
        pass
    cat = load(f'{REPOS}/law/data/korean_statutes_catalog.json')
    for s in cat.get('statutes', []):
        items.append({'t': s['law_name'], 'd': '법령 · ' + (s.get('category') or ''), 'u': 'statutes.html?law=' + urllib.parse.quote(s['law_name']), 'k': '법령 법률'})
    # 판례·결정 — 최근 연도부터 (cases.html?t=prec&id=<id>&y=<year> 로 바로 연다)
    for typ in ('prec', 'detc', 'expc', 'decc'):
        for y in ('2026', '2025'):
            path = f'{REPOS}/law/data/archive/search/{typ}-{y}.json'
            if not os.path.exists(path):
                continue
            try:
                rows = load(path)
            except Exception:
                continue
            for r in rows[:2500]:
                items.append({'t': r[1], 'd': ' · '.join(x for x in [{'prec': '판례', 'detc': '헌재 결정', 'expc': '법령해석', 'decc': '행정심판'}[typ], r[2]] if x),
                              'u': f'cases.html?t={typ}&id=' + urllib.parse.quote(str(r[0])) + '&y=' + y})
    for p in cat.get('precedents', []):
        items.append({'t': p.get('case_name') or p.get('case_no'), 'd': ' · '.join(x for x in ['판례', p.get('court'), p.get('case_no'), p.get('date')] if x),
                      'u': 'cases.html?q=' + urllib.parse.quote(p.get('case_no') or p.get('case_name') or ''), 'k': p.get('category', '')})
    write('law', '법령·판례', items, count=len(items))


def asset():
    uni = load(f'{REPOS}/asset/data/market/universe.json')
    items = []
    for r in uni.get('items', []):
        key, name, market, typ, price, chg = r[0], r[1], r[2], r[3], r[4], r[5]
        base = key if re.fullmatch(r'\d{6}', str(key)) is None else f"{key}.{'KQ' if market == 'KOSDAQ' else 'KS'}"
        items.append({'t': name, 'd': ' · '.join(x for x in [market, typ] if x), 'u': '#/s/' + urllib.parse.quote(base), 'k': str(key)})
    write('asset', '자산', items, count=len(items))


def camp():
    d = remote(f'{LIVE}/camp/explore/data/campgrounds.lite.json')
    items = []
    for c in d.get('camps', []):
        items.append({'t': c.get('name'), 'd': ' · '.join(x for x in [c.get('sido'), c.get('sigungu'), c.get('addr')] if x),
                      'u': '#/place/' + urllib.parse.quote(str(c.get('id'))), 'k': ' '.join(c.get('types') or [])})
    write('camp', '캠핑장', items, count=len(d.get('camps', [])))


def art():
    d = remote(f'{LIVE}/art/data/v2/search/paintings.json')
    rows = d.get('rows', [])
    artists = d.get('artists', [])
    museums = d.get('museums', [])
    items = []
    for r in rows:
        a = artists[r[3]][0] if isinstance(r[3], int) and r[3] < len(artists) else ''
        m = museums[r[4]] if isinstance(r[4], int) and r[4] < len(museums) else ''
        y = r[11] if len(r) > 11 and r[11] else ''
        items.append({'t': r[1], 'd': ' · '.join(x for x in [a, m, str(y)] if x), 'u': 'w/' + urllib.parse.quote(r[0]) + '.html',
                      'k': ' '.join(x for x in [a, r[2] or ''] if x)})
    write('art', '작품', items, count=len(rows))


def people():
    meta = remote(f'{LIVE}/people/data/search/meta.json')
    rows = []
    for sh in meta.get('shards', []):
        if len(rows) >= 26000:
            break
        try:
            part = remote(f"{LIVE}/people/data/search/{sh['key']}.json")
        except Exception:
            continue
        rows.extend(part)
    rows.sort(key=lambda r: -(r[7] if isinstance(r[7], (int, float)) else 0))
    items = []
    for r in rows[:22000]:
        role = r[4] or ''
        items.append({'t': r[1], 'd': ' · '.join(x for x in [role, r[10] or '', (r[6] or '')] if x),
                      'u': 'person.html?id=' + urllib.parse.quote(r[0]),
                      'k': ' '.join([r[2] or ''] + (r[3] or [])[:2])})
    write('people', '인물', items, count=meta.get('total'))


def culture():
    d = load(f'{REPOS}/culture4/public/data/performances.json')
    items = []
    for p in d:
        items.append({'t': p.get('title'), 'd': ' · '.join(x for x in [p.get('venue'), p.get('date'), p.get('category')] if x),
                      'u': 'p/' + urllib.parse.quote(str(p.get('id'))) + '/'})
    write('culture', '공연·전시', items, count=len(d))


def news():
    d = remote(f'{LIVE}/news/data/today.json')
    items = []
    for iss in d.get('issues', []):
        items.append({'t': iss.get('title'), 'd': ' · '.join(x for x in ['오늘의 이슈', iss.get('press'), d.get('date')] if x),
                      'u': '?issue=' + urllib.parse.quote(str(iss.get('id'))), 'k': '이슈'})
    for name, rows in (d.get('sections') or {}).items():
        for r in rows or []:
            if r.get('title'):
                items.append({'t': r['title'], 'd': ' · '.join(x for x in [name, '뉴스', d.get('date')] if x), 'u': r.get('url') or './', 'k': name})
    for r in d.get('more') or []:
        if r.get('title'):
            items.append({'t': r['title'], 'd': ' · '.join(x for x in ['더 읽을 기사', d.get('date')] if x), 'u': r.get('url') or './'})
    for e in d.get('entities') or []:
        items.append({'t': e.get('name'), 'd': '오늘 뉴스 인물·기관', 'u': 'v2/persons/?q=' + urllib.parse.quote(e.get('name') or ''), 'k': e.get('type', '')})
    for r in d.get('reporters') or []:
        items.append({'t': r.get('name'), 'd': ' · '.join(x for x in [r.get('press'), '기자'] if x), 'u': r.get('profile') or './', 'k': r.get('press', '')})
    write('news', '이슈·기사', items, count=len(items), note='오늘 수집분 기준')


def lets():
    reg = load(f'{REPOS}/lets/config/hub_registry.json')
    items = [{'t': s['name'], 'd': (s.get('subtitle') or ''), 'u': s['site'], 'k': s['id'] + ' ' + s.get('category', '')} for s in reg['services']]
    for t, d, u in [('통합 활동·내 기록', '최근 본·좋아요·메모를 한곳에서', 'me.html'), ('운영 관제', '수집·배포 상태와 이상 징후', 'monitor.html'), ('펄스', '서비스 상태 요약', 'pulse.html'), ('디자인 시스템', 'LDS — 전 서비스 공통 규격', 'showcase/'), ('인수인계', '작업 인계 문서', 'handoff.html')]:
        items.append({'t': t, 'd': d, 'u': u})
    write('lets', '서비스', items)


APPS = {'insu': insu, 'music': music, 'cart': cart, 'hair': hair, 'cctv': cctv, 'meat': meat,
        'law': law, 'asset': asset, 'camp': camp, 'art': art, 'people': people, 'culture': culture,
        'news': news, 'lets': lets}

if __name__ == '__main__':
    import urllib.parse  # noqa: E402  (cart 등에서 사용)
    for app in sys.argv[1:] or list(APPS):
        APPS[app]()
