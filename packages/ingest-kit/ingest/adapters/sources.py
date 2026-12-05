"""보험 정보 공개 플랫폼 목록 — 보험사 홈페이지 밖에서 약관·공시·분쟁·통계·정책 자료를 모으는 곳.
개인·비영리가 받을 수 없는 보험사 API 는 쓰지 않는다. 누구나 열람하는 공공기관·협회·연구기관·소비자기관 공개 페이지만 둔다.
※ 주소는 공개 사이트 구조에 대한 지식으로 적었고 샌드박스에서는 접속이 막혀 확인하지 못했다. 실제 접속은 수집 워커(아이맥)가 하며,
  접속 실패·빈 페이지는 작업 실패로 남아 `ingest.py status` 로 어느 플랫폼이 통하는지 가려낸다.

follow: 같은 호스트에서 글자·주소에 아래 낱말이 든 링크만 따라간다(보험과 무관한 메뉴로 번지는 것을 막음). depth: 따라갈 단계 수.
max_links: 한 쪽에서 새로 올리는 링크 수 상한."""
import re, urllib.parse

KEYWORDS = re.compile(r"보험|약관|보장|실손|분쟁|공시|보험금|보험료|상품|연금|요율|통계|피해구제|표준|소비자|가이드|사례|비교|민원")

PLATFORMS = {
    "fine.fss.or.kr": {"name": "금감원 파인", "seeds": ["https://fine.fss.or.kr/"], "depth": 2, "max_links": 40},
    "finlife.fss.or.kr": {"name": "금융상품한눈에", "seeds": ["https://finlife.fss.or.kr/"], "depth": 2, "max_links": 40},
    "www.fss.or.kr": {"name": "금융감독원", "seeds": ["https://www.fss.or.kr/"], "depth": 2, "max_links": 40},
    "e-insmarket.or.kr": {"name": "보험다모아", "seeds": ["https://e-insmarket.or.kr/"], "depth": 2, "max_links": 40},
    "www.kidi.or.kr": {"name": "보험개발원", "seeds": ["https://www.kidi.or.kr/"], "depth": 2, "max_links": 40},
    "www.kili.re.kr": {"name": "보험연구원", "seeds": ["https://www.kili.re.kr/"], "depth": 2, "max_links": 40},
    "www.klia.or.kr": {"name": "생명보험협회", "seeds": ["https://www.klia.or.kr/"], "depth": 2, "max_links": 40},
    "www.knia.or.kr": {"name": "손해보험협회", "seeds": ["https://www.knia.or.kr/"], "depth": 2, "max_links": 40},
    "www.kca.go.kr": {"name": "한국소비자원", "seeds": ["https://www.kca.go.kr/"], "depth": 2, "max_links": 40},
    "www.consumer.go.kr": {"name": "소비자24", "seeds": ["https://www.consumer.go.kr/"], "depth": 2, "max_links": 40},
    "www.ftc.go.kr": {"name": "공정거래위원회", "seeds": ["https://www.ftc.go.kr/"], "depth": 2, "max_links": 30},
    "www.hira.or.kr": {"name": "건강보험심사평가원", "seeds": ["https://www.hira.or.kr/"], "depth": 2, "max_links": 30},
    "www.nhis.or.kr": {"name": "국민건강보험공단", "seeds": ["https://www.nhis.or.kr/"], "depth": 2, "max_links": 30},
}

def platform(url):
    return PLATFORMS.get(urllib.parse.urlparse(url).netloc.lower())

def site_slug(url):
    """저장 경로에 쓰는 짧은 이름: 알려진 플랫폼은 호스트 슬러그, 그 밖은 호스트 그대로."""
    return re.sub(r"[^a-z0-9]+", "-", urllib.parse.urlparse(url).netloc.lower()).strip("-") or "site"

def seed_urls():
    return [u for p in PLATFORMS.values() for u in p["seeds"]]

def pick_links(page_url, links, texts, depth):
    """플랫폼 안에서 따라갈 링크: 같은 호스트 · 보험 관련 낱말 · 깊이 제한 · 개수 상한. 알 수 없는 호스트는 따라가지 않는다."""
    plat = platform(page_url)
    if not plat or depth >= plat["depth"]:
        return []
    host = urllib.parse.urlparse(page_url).netloc.lower()
    out = []
    for u in sorted(links):
        pu = urllib.parse.urlparse(u)
        if pu.netloc.lower() != host or pu.scheme not in ("http", "https"):
            continue
        if re.search(r"login|logout|join|sitemap|print|search", pu.path, re.I):
            continue
        if KEYWORDS.search(texts.get(u, "") + urllib.parse.unquote(u)):
            out.append(u.split("#")[0])
    return list(dict.fromkeys(out))[: plat["max_links"]]
