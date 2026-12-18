#!/usr/bin/env python3
"""LDS v5.2 수직 레일 검수기 — §13 세 규칙을 라이브 화면에서 수치로 판정한다.

사용:
    python3 tools/lds-rail-audit.py https://pyw31337.github.io/insu/ [더 많은 URL…]
    python3 tools/lds-rail-audit.py --widths 320,390,1440 --json out.json URL…

재는 것:
  1. 머리말 레일(로고 왼쪽 끝, 머리말 내용 오른쪽 끝) vs 본문 텍스트/카드 좌우 끝
  2. h1 줄 수 · <br> 개수 (제목 1줄 원칙)
  3. 4줄 이상 이어지는 p (읽기 폭 없음)
  4. BETA 배지 · 마이페이지 진입 링크 · 문서 가로 넘침 · JS 오류

playwright(python) 필요. 브라우저 경로는 PEOPLE_CHROME 또는 기본 캐시 경로.
"""
import argparse, json, os, sys

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sys.exit("playwright 가 필요합니다: pip install playwright && playwright install chromium")

CHROME = os.environ.get(
    "PEOPLE_CHROME",
    "/workspace/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell",
)

PROBE = r"""
() => {
  const vis = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const hc = [...document.querySelectorAll('header, .site-header, #site-header, .topbar, .hdr, .hd, .la-header, .top-bar, .gnb')]
    .filter(vis).map(e => ({e, r: e.getBoundingClientRect()}))
    .filter(o => o.r.top < 160 && o.r.height > 24 && o.r.height < 260)
    .sort((a,b) => a.r.top - b.r.top);
  const header = hc.length ? hc[0].e : null;
  let railL = null, railR = null, logoRect = null, headerRect = null;
  if (header) {
    headerRect = header.getBoundingClientRect();
    const logoEl = header.querySelector('.brand, .logo, .la-brand, .brand__sym, .brand-sym, [class*="brand__mark"], [class*="brand"], [class*="logo"], a[href="index.html"], a[href="./"], a[href="/"]');
    logoRect = logoEl && vis(logoObj(logoEl)) ? logoObj(logoEl).getBoundingClientRect() : null;
    const hpr = parseFloat(getComputedStyle(header).paddingRight) || 0;
    // 레일 오른쪽 = 머리말 안에서 가장 오른쪽에 있는 글자/조작 요소의 오른쪽 끝
    let maxR = -Infinity, minL = Infinity;
    const walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT);
    let tn;
    while ((tn = walker.nextNode())) {
      if (!tn.textContent.trim()) continue;
      const rng = document.createRange(); rng.selectNodeContents(tn);
      for (const r of rng.getClientRects()) { if (r.width < 1) continue; maxR = Math.max(maxR, r.right); minL = Math.min(minL, r.left); }
    }
    for (const el of header.querySelectorAll('button, a, svg, input')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width >= headerRect.width - 1) continue;
      maxR = Math.max(maxR, r.right); minL = Math.min(minL, r.left);
    }
    railL = logoRect ? logoRect.left : (isFinite(minL) ? minL : headerRect.left + (parseFloat(getComputedStyle(header).paddingLeft) || 0));
    railR = isFinite(maxR) ? maxR : headerRect.right - hpr;
    if (railR < railL + 120) railR = headerRect.right - hpr;   // 우측 요소가 없는 머리말
  }
  const mainEl = document.querySelector('main') || document.body;
  const inScroll = (el) => {
    let p = el.parentElement;
    while (p && p !== document.body) {
      const ps = getComputedStyle(p);
      if ((ps.overflowX === 'auto' || ps.overflowX === 'scroll' || ps.overflowX === 'hidden') && p.scrollWidth > p.clientWidth + 4) return true;
      p = p.parentElement;
    }
    return false;
  };
  const sel = (el) => el.tagName.toLowerCase() + (el.id ? '#'+el.id : '') +
    ((typeof el.className === 'string' && el.className.trim()) ? '.' + el.className.trim().split(/\s+/).slice(0,2).join('.') : '');
  const textL = [], textR = [], boxL = [], boxR = [];
  const walker = document.createTreeWalker(mainEl, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const txt = n.textContent.trim();
    if (!txt) continue;
    const pe = n.parentElement;
    if (!pe || !vis(pe) || ['script','style','template','noscript'].includes(pe.tagName.toLowerCase())) continue;
    if (getComputedStyle(pe).position === 'fixed' || inScroll(pe)) continue;
    const rng = document.createRange(); rng.selectNodeContents(n);
    for (const r of rng.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      if (railL !== null && r.left < railL - 1) textL.push({sel: sel(pe), txt: txt.slice(0,28), d: Math.round((railL - r.left)*10)/10});
      if (railR !== null && r.right > railR + 1) textR.push({sel: sel(pe), txt: txt.slice(0,28), d: Math.round((r.right - railR)*10)/10});
    }
  }
  for (const el of mainEl.querySelectorAll('*')) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el);
    if (s.position === 'fixed' || s.position === 'absolute') continue;
    const hasBorder = parseFloat(s.borderLeftWidth) > 0 || parseFloat(s.borderRightWidth) > 0;
    const hasShadow = s.boxShadow && s.boxShadow !== 'none';
    if (!hasBorder && !hasShadow) continue;
    if (!el.textContent.trim() || inScroll(el)) continue;
    const r = el.getBoundingClientRect();
    if (railL !== null && r.left < railL - 1) boxL.push({sel: sel(el), d: Math.round((railL - r.left)*10)/10});
    if (railR !== null && r.right > railR + 1) boxR.push({sel: sel(el), d: Math.round((r.right - railR)*10)/10});
  }
  const dedup = (arr) => { const m = new Map(); for (const o of arr) { const k = o.sel + '|' + (o.txt||''); if (!m.has(k) || m.get(k).d < o.d) m.set(k, o); } return [...m.values()].sort((a,b)=>b.d-a.d); };
  const titles = [...document.querySelectorAll('h1')].filter(vis).map(h => {
    const rng = document.createRange(); rng.selectNodeContents(h);
    const rects = [...rng.getClientRects()].filter(r => r.width > 1);
    const tops = [...new Set(rects.map(r => Math.round(r.top)))];
    return {text: h.textContent.replace(/\s+/g,' ').trim().slice(0,70), lines: tops.length,
            brs: h.querySelectorAll('br').length, w: Math.round(h.getBoundingClientRect().width),
            font: getComputedStyle(h).fontSize, maxW: getComputedStyle(h).maxWidth};
  });
  const beta = [...document.querySelectorAll('body *')].filter(e => e.childElementCount === 0 && /^(BETA|β)$/.test((e.textContent||'').trim())).map(sel);
  const menu = [...document.querySelectorAll('header a, header button, nav a, nav button, .tabbar a, .lds-tabbar a')].map(a => (((a.textContent||'') + ' ' + (a.getAttribute('aria-label')||'') + ' ' + (a.getAttribute('href')||'')).replace(/\s+/g,' ').trim()));
  const longs = [...mainEl.querySelectorAll('p, li')].filter(vis).map(p => {
    const cs = getComputedStyle(p);
    const lh = parseFloat(cs.lineHeight) || 20;
    const box = p.getBoundingClientRect();
    return {lines: Math.round(box.height / lh), w: Math.round(box.width), maxW: cs.maxWidth, sel: sel(p), txt: p.textContent.replace(/\s+/g,' ').trim().slice(0,40)};
  }).filter(o => o.lines >= 4 && (o.maxW === 'none' || parseFloat(o.maxW) > 900)).slice(0,8);
  return {
    url: location.href, vw: innerWidth,
    header: headerRect ? {l: Math.round(headerRect.left), r: Math.round(headerRect.right), t: Math.round(headerRect.top), h: Math.round(headerRect.height)} : null,
    railL: railL === null ? null : Math.round(railL*10)/10,
    railR: railR === null ? null : Math.round(railR*10)/10,
    logoL: logoRect ? Math.round(logoRect.left*10)/10 : null,
    textL: dedup(textL).slice(0,8), textR: dedup(textR).slice(0,8), boxL: dedup(boxL).slice(0,8), boxR: dedup(boxR).slice(0,8),
    nTextL: textL.length, nTextR: textR.length, nBoxL: boxL.length, nBoxR: boxR.length,
    titles, beta, hasMy: menu.some(t => /마이|내 ?자산|내 ?재산|내 ?정보|mypage|my\.html|#\/me|member/i.test(t)),
    hasLogin: menu.some(t => /로그인|login|signin|sign-in/i.test(t)),
    longs, ovf: document.documentElement.scrollWidth - innerWidth,
  };
}
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("urls", nargs="+")
    ap.add_argument("--widths", default="320,390,1440")
    ap.add_argument("--height", type=int, default=900)
    ap.add_argument("--json", default=None)
    ap.add_argument("--wait", type=int, default=2400)
    a = ap.parse_args()
    widths = [int(x) for x in a.widths.split(",")]
    rows, fails = [], 0
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        for url in a.urls:
            for w in widths:
                ctx = b.new_context(viewport={"width": w, "height": a.height}, is_mobile=(w < 500), has_touch=(w < 500))
                page = ctx.new_page()
                errs = []
                page.on("pageerror", lambda e: errs.append(str(e)[:100]))
                try:
                    page.goto(url, wait_until="domcontentloaded", timeout=45000)
                    page.wait_for_timeout(a.wait)
                    d = page.evaluate(PROBE)
                except Exception as e:
                    print(f"FAIL {url} @{w}: {e}")
                    ctx.close(); fails += 1; continue
                d.update(width=w, errs=list(errs))
                rows.append(d)
                bad = d["nTextL"] + d["nTextR"] + d["nBoxL"] + d["nBoxR"]
                flags = []
                if bad: flags.append(f"레일밖 tL{d['nTextL']}/tR{d['nTextR']}/bL{d['nBoxL']}/bR{d['nBoxR']}")
                if d["vw"] >= 1024 and any(t["lines"] > 1 for t in d["titles"]): flags.append("제목2줄+")
                if any(t["brs"] for t in d["titles"]): flags.append("h1 br")
                if d["beta"]: flags.append("BETA")
                if d["longs"]: flags.append(f"긴문단{d['longs'].__len__()}")
                if d["ovf"] > 0: flags.append(f"가로넘침{d['ovf']}")
                if errs: flags.append(f"JS오류{len(errs)}")
                if flags: fails += 1
                print(f"{w:>4}px {url}\n       rail={d['railL']}..{d['railR']} {' '.join(flags) or 'OK'}")
                for k in ("textL","textR","boxL","boxR"):
                    for o in d[k][:3]:
                        print(f"        {k} {o['sel']} {o.get('txt','')} +{o['d']}px")
                ctx.close()
        b.close()
    if a.json:
        json.dump(rows, open(a.json, "w"), ensure_ascii=False, indent=1)
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
