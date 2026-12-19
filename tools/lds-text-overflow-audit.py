#!/usr/bin/env python3
"""LDS §29-3 텍스트 박스 이탈 검수기 — 글자가 자기 박스 밖으로 나가는 곳을 라이브 화면에서 잰다.

사용:
    python3 tools/lds-text-overflow-audit.py https://pyw31337.github.io/culture/ [URL…]
    python3 tools/lds-text-overflow-audit.py --widths 320,390,768,1440 --follow 6 URL…
    python3 tools/lds-text-overflow-audit.py --json out.json URL…

재는 것 (2026-12-19 보강 — §14.2·§29-9·§30-7·§30-8·§31-7):
  [이탈] 글자 덩어리(텍스트 노드) 하나하나의 오른쪽·왼쪽 끝이, 그 글자를 담은 가장 가까운 블록 박스를
  1.5px 넘게 벗어나면 위반. 의도한 잘림(overflow hidden/auto/scroll/clip — 말줄임·캐러셀)은 제외.
  [가로넘침] documentElement.scrollWidth - innerWidth > 0.
  [라벨 2줄 꺾임] 헤더·탭·버튼·칩의 짧은 라벨(비공백 20자 이하)이 두 줄 이상으로 꺾이면 위반
  (768px 중간 구간에서 가장 흔한 결함 — §14.2).
  [placeholder 잘림] 값이 빈 input 의 placeholder 실제 렌더 폭이 내용 폭(가로 padding 제외)을 넘으면 위반 (§31-7).
  [네이티브 날짜입력] 보이는 input[type=date|datetime-local|time|month|week] → 위반 (§30-7).
  [hidden 덮임] hidden 속성이 있는데 display 규칙에 되살아난 가시 요소 → 위반 (§29-9).
  --follow N: 첫 화면의 같은 도메인 링크를 N개까지 따라가 함께 잰다(상세 화면 포함).
  --open-first N: 목록의 카드·행(a[href], [role=button], .card)을 N개 눌러 열린 모달도 잰다.

종료 코드: 위반 0건이면 0, 있으면 1.
playwright(python) 필요. 브라우저 경로는 LDS_CHROME 환경변수로 지정할 수 있다.
"""
import argparse, json, os, sys
from urllib.parse import urljoin, urlparse

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sys.exit("playwright 가 필요합니다: pip install playwright && playwright install chromium")

PROBE = r"""
() => {
  const bad = [], seen = new Set(), wrapped = [], placeholders = [], dates = [], hiddenShown = [];
  const sel = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
    ((typeof el.className === 'string' && el.className.trim()) ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '');
  const vis = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.textContent.trim()) continue;
    const el = node.parentElement;
    if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) continue;
    let box = el;
    while (box && getComputedStyle(box).display === 'inline') box = box.parentElement;
    if (!box || seen.has(box)) continue;
    const cs = getComputedStyle(box);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (/(^|\s)(sr-only|visually-hidden|skip-link)(\s|$)/.test(typeof box.className === 'string' ? box.className : '') || (box.getBoundingClientRect().width <= 2 && box.getBoundingClientRect().height <= 2)) continue;
    if (/(hidden|auto|scroll|clip)/.test(cs.overflowX)) continue;
    // 위쪽 어느 조상이 가로로 잘라 주면(스크롤 줄·캐러셀) 그 안에서는 이탈이 아니다.
    let clipped = false;
    for (let p = box.parentElement; p; p = p.parentElement) {
      if (/(hidden|auto|scroll|clip)/.test(getComputedStyle(p).overflowX) && p !== document.documentElement && p !== document.body) { clipped = true; break; }
    }
    if (clipped) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rr = range.getBoundingClientRect();
    if (!rr.width) continue;
    const br = box.getBoundingClientRect();
    if (rr.right > br.right + 1.5 || rr.left < br.left - 1.5) {
      seen.add(box);
      bad.push({ sel: sel(box), txt: node.textContent.trim().slice(0, 40), over: Math.round(Math.max(rr.right - br.right, br.left - rr.left)) });
    }
  }

  // [라벨 2줄 꺾임] 헤더·탭·버튼·칩의 짧은 라벨(≤ 20자)이 2줄 이상이면 위반 (§14.2)
  const labelSel = 'header a, header button, nav a, nav button, .site-header a, .site-header button, button, [role="tab"], [role="button"], .lds-chip, .chip, .pill, .lds-badge, .lds-pick';
  const seenLabel = new Set();
  document.querySelectorAll(labelSel).forEach((el) => {
    if (seenLabel.has(el) || !vis(el)) return;
    seenLabel.add(el);
    const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!txt || txt.length > 20) return;
    const blockChild = [...el.children].some((c) => {
      if (c.tagName.toLowerCase() === 'svg') return false;
      return !/^(inline|inline-flex|inline-block|inline-grid|contents|none)/.test(getComputedStyle(c).display);
    });
    if (blockChild) return;
    const rng = document.createRange(); rng.selectNodeContents(el);
    const tops = [];
    for (const r of rng.getClientRects()) {
      if (r.width < 2 || r.height < 2) continue;
      const t = Math.round(r.top);
      if (!tops.some((x) => Math.abs(x - t) < Math.max(4, r.height * 0.5))) tops.push(t);
    }
    if (tops.length > 1) wrapped.push({ sel: sel(el), txt: txt.slice(0, 30), lines: tops.length });
  });

  // [placeholder 잘림] 값이 빈 input 의 placeholder 렌더 폭이 내용 폭을 넘으면 위반 (§31-7)
  try {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    document.querySelectorAll('input[placeholder]').forEach((el) => {
      if (!vis(el) || el.type === 'hidden' || (el.value && el.value.length)) return;
      const ph = el.getAttribute('placeholder') || ''; if (!ph) return;
      const cs = getComputedStyle(el);
      ctx.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' ');
      if ('letterSpacing' in ctx) { try { ctx.letterSpacing = cs.letterSpacing; } catch (e) { /* 무시 */ } }
      const w = ctx.measureText(ph).width;
      const content = el.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
      if (content > 0 && w > content - 2) placeholders.push({ sel: sel(el), txt: ph.slice(0, 40), need: Math.round(w), have: Math.round(content) });
    });
  } catch (e) { /* canvas 미지원 환경 */ }

  // [네이티브 날짜입력] §30-7
  document.querySelectorAll('input[type="date"], input[type="datetime-local"], input[type="time"], input[type="month"], input[type="week"]').forEach((el) => {
    if (vis(el)) dates.push({ sel: sel(el), type: el.type });
  });

  // [hidden 덮임] hidden 속성인데 display 규칙이 되살린 요소 (§29-9)
  document.querySelectorAll('[hidden]').forEach((el) => { if (vis(el)) hiddenShown.push({ sel: sel(el) }); });

  return {
    bad: bad.slice(0, 12), n: bad.length, ovf: document.documentElement.scrollWidth - innerWidth,
    wrapped: wrapped.slice(0, 12), wrapped_n: wrapped.length,
    placeholders: placeholders.slice(0, 8), placeholder_n: placeholders.length,
    dates: dates.slice(0, 8), date_n: dates.length,
    hidden: hiddenShown.slice(0, 8), hidden_n: hiddenShown.length,
  };
}
"""

LINKS = r"""
(max) => [...document.querySelectorAll('a[href]')].map(a => a.href)
  .filter(h => h.startsWith(location.origin) && !h.includes('#') && !/\.(pdf|zip|png|jpe?g|webp|svg|json|xml|txt)$/i.test(h))
  .filter((h, i, all) => all.indexOf(h) === i).slice(0, max)
"""

OPENABLE = "a[href*='#'], [role='button'][class*='card'], [class*='card'], article, li[class*='item'], [data-id]"


def audit_page(page, url, width, open_first):
    results = []
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_timeout(2500)
    except Exception as e:  # noqa: BLE001
        return [{"url": url, "error": str(e)[:80]}]
    r = page.evaluate(PROBE)
    results.append({"url": url, "width": width, "mode": "page", **r})
    for i in range(open_first):
        try:
            els = page.query_selector_all(OPENABLE)
            els = [e for e in els if e.is_visible()]
            if i >= len(els):
                break
            els[i].click(timeout=3000, force=True)
            page.wait_for_timeout(1200)
            r = page.evaluate(PROBE)
            results.append({"url": url, "width": width, "mode": f"open#{i + 1}", **r})
            page.keyboard.press("Escape")
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            page.wait_for_timeout(1500)
        except Exception:  # noqa: BLE001
            break
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("urls", nargs="+")
    ap.add_argument("--widths", default="320,390,768,1440")
    ap.add_argument("--follow", type=int, default=0, help="같은 도메인 링크를 N개까지 따라가 잰다")
    ap.add_argument("--open-first", type=int, default=0, help="목록 항목을 N개 열어 모달도 잰다")
    ap.add_argument("--json")
    args = ap.parse_args()
    widths = [int(w) for w in args.widths.split(",")]
    chrome = os.environ.get("LDS_CHROME")
    out, violations = [], 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chrome) if chrome else pw.chromium.launch()
        for width in widths:
            page = browser.new_page(viewport={"width": width, "height": 900})
            for base in args.urls:
                targets = [base]
                if args.follow:
                    try:
                        page.goto(base, wait_until="domcontentloaded", timeout=60000)
                        page.wait_for_timeout(1500)
                        targets += [u for u in page.evaluate(LINKS, args.follow) if u.rstrip("/") != base.rstrip("/")]
                    except Exception:  # noqa: BLE001
                        pass
                for url in targets:
                    for r in audit_page(page, url, width, args.open_first):
                        out.append(r)
                        if r.get("error"):
                            print(f"[ERR] {width}px {r['url']} {r['error']}")
                            continue
                        wn = r.get("wrapped_n", 0); pn = r.get("placeholder_n", 0)
                        dn = r.get("date_n", 0); hn = r.get("hidden_n", 0)
                        total = r["n"] + (1 if r["ovf"] > 0 else 0) + wn + pn + dn + hn
                        if total:
                            violations += total
                            print(f"[FAIL] {width}px {r['mode']} {r['url']} 이탈 {r['n']}건 · 가로넘침 {r['ovf']}px"
                                  f" · 라벨2줄 {wn}건 · placeholder {pn}건 · 날짜입력 {dn}건 · hidden덮임 {hn}건")
                            for b in r["bad"][:6]:
                                print(f"       이탈 {b['sel']} “{b['txt']}” +{b['over']}px")
                            for b in r.get("wrapped", [])[:6]:
                                print(f"       라벨2줄 {b['sel']} “{b['txt']}” {b['lines']}줄")
                            for b in r.get("placeholders", [])[:6]:
                                print(f"       placeholder {b['sel']} “{b['txt']}” 필요 {b['need']}px > 내용 {b['have']}px")
                            for b in r.get("dates", [])[:6]:
                                print(f"       네이티브 날짜입력 {b['sel']} type={b['type']}")
                            for b in r.get("hidden", [])[:6]:
                                print(f"       hidden 덮임 {b['sel']}")
            page.close()
        browser.close()
    checked = len([r for r in out if not r.get("error")])
    print(f"[text-overflow] 측정 {checked}건 · 위반 {violations}건")
    if args.json:
        json.dump(out, open(args.json, "w"), ensure_ascii=False, indent=1)
    sys.exit(1 if violations else 0)


if __name__ == "__main__":
    main()
