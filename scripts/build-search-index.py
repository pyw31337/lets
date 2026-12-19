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
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

REPOS = os.environ.get('LETS_REPOS', '/workspace/repos')
LIVE = os.environ.get('LETS_LIVE', 'https://pyw31337.github.io')
KST = timezone(timedelta(hours=9))
CAP = 50000  # 서비스당 최대 항목 (2026-12-18 12,000 상한 해제 — 전량 수록)
ART_CAP = 50000  # 렛츠아트는 전체 94,259점 중 명화→현대→조각 순으로 상위만(파일 약 8MB, 10MB 안전선 이하)

# 저장소 루트 기준 배포 위치. 여기 없는 서비스는 저장소 루트의 search-index.json.
DEST = {
    'camp': 'camping-atlas/public/search-index.json',
    'culture': 'public/search-index.json',
    'meat': 'public/search-index.json',
    'calendar': 'public/search-index.json',
    'metro': 'public/search-index.json',
}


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


def write(app, label, items, count=None, note=None, cap=None):
    limit = CAP if cap is None else cap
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
        if len(out) >= limit:
            break
    today = datetime.now(KST).strftime('%Y-%m-%d')
    doc = {'app': app, 'label': label, 'updated': today, 'count': count if count is not None else len(out), 'items': out}
    if note:
        doc['note'] = note
    dests = [os.path.join(REPOS, app, DEST.get(app, 'search-index.json'))]
    if app == 'calendar':               # Vite 원본(public-vite)과 배포용 public 둘 다 갱신
        dests.append(os.path.join(REPOS, app, 'public-vite', 'search-index.json'))
    text = json.dumps(doc, ensure_ascii=False, separators=(',', ':'))
    for dest in dests:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, 'w', encoding='utf-8') as f:
            f.write(text)
        print(f'{app}: {len(out)} items (count {doc["count"]}), {os.path.getsize(dest)/1024:.0f}KB -> {dest}')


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
    write('music', '곡', items, count=(d.get('meta') or {}).get('total') or len(tracks))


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
    # 저장소의 cctv_core.json 보다 매일 배포되는 라이브 본이 최신(월드투어·노선 갱신)
    d = remote(f'{LIVE}/cctv/data/cctv_core.json')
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
    # data/market/ 은 배포 산출물(gitignore) — 라이브 공개본을 읽는다
    uni = remote(f'{LIVE}/asset/data/market/universe.json')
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
    # 렛츠아트 검색 색인은 14,000행 조각(vocab.parts)으로 나뉜다 — 사진(photos)을 뺀 작품 조각을 모두 합쳐
    # 전체 작품 수를 세고, 공용 헤더 검색에는 ART_CAP 까지(명화 → 현대 → 조각 순) 싣는다.
    vocab = remote(f'{LIVE}/art/data/v2/search/vocab.json')
    parts = [p for p in vocab.get('parts', []) if not p.startswith('photos')]
    items = []
    total = 0
    for part in parts:
        d = remote(f'{LIVE}/art/data/v2/search/{part}.json')
        rows = d.get('rows', [])
        total += len(rows)
        if len(items) >= ART_CAP:
            continue
        artists = d.get('artists', [])
        museums = d.get('museums', [])
        for r in rows:
            a = artists[r[3]][0] if isinstance(r[3], int) and r[3] < len(artists) else ''
            m = museums[r[4]] if isinstance(r[4], int) and r[4] < len(museums) else ''
            y = r[11] if len(r) > 11 and r[11] else ''
            items.append({'t': r[1], 'd': ' · '.join(x for x in [a, m, str(y)] if x), 'u': 'w/' + urllib.parse.quote(r[0]) + '.html',
                          'k': ' '.join(x for x in [a, r[2] or ''] if x)})
    write('art', '작품', items, count=total, cap=ART_CAP,
          note=f'전체 {total:,}점 중 상위 {ART_CAP:,}점 수록(헤더 검색 성능 안전선) · 전체는 렛츠아트 자체 검색에서')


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
    d = load(f'{REPOS}/culture/public/data/performances.json')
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
    items = []
    for s in reg['services']:
        # hub_registry.json 23개 서비스를 그대로 싣는다. 사이트 주소가 없는 서비스(비공개·레거시)는
        # 저장소 주소로 연결해 색인에서 빠지지 않게 한다.
        u = s.get('site') or (('https://github.com/' + s['repo']) if s.get('repo') else '')
        items.append({'t': s['name'], 'd': (s.get('subtitle') or ''), 'u': u, 'k': s['id'] + ' ' + s.get('category', '')})
    for t, d, u in [('통합 활동·내 기록', '최근 본·좋아요·메모를 한곳에서', 'me.html'), ('운영 관제', '수집·배포 상태와 이상 징후', 'monitor.html'), ('펄스', '서비스 상태 요약', 'pulse.html'), ('디자인 시스템', 'LDS — 전 서비스 공통 규격', 'showcase/'), ('인수인계', '작업 인계 문서', 'handoff.html')]:
        items.append({'t': t, 'd': d, 'u': u})
    write('lets', '서비스', items, count=len(items))


CALENDAR_ITEMS = [
    ('통합검색', '일정·채팅·메모·사진을 한 번에 (로그인한 달력 안)', 'index.html', '검색'),
    ('달력', '월간 일정과 가능 날짜', 'index.html', '일정'),
    ('채팅', '모임 대화', 'index.html', '대화'),
    ('메모', '달력에 남긴 메모', 'index.html', '메모'),
    ('정산', '비용 나누기', 'index.html', '정산'),
    ('사진', '모임 사진 보관함', 'index.html', '사진'),
]


def calendar():
    items = [{'t': t, 'd': d, 'u': u, 'k': k} for t, d, u, k in CALENDAR_ITEMS]
    write('calendar', '화면', items, note='일정 내용은 로그인한 달력의 통합검색에서 찾습니다.')


APPS = {'insu': insu, 'music': music, 'cart': cart, 'hair': hair, 'cctv': cctv, 'meat': meat,
        'law': law, 'asset': asset, 'camp': camp, 'art': art, 'people': people, 'culture': culture,
        'news': news, 'calendar': calendar, 'lets': lets}

if __name__ == '__main__':
    for app in sys.argv[1:] or list(APPS):
        APPS[app]()
