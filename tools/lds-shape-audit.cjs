#!/usr/bin/env node
/* LDS §33 모양·밀도 검수기 — 실제 렌더링을 재서 위반을 센다.
 *   node tools/lds-shape-audit.cjs [--widths 320,390] [--follow 3] [--out report.json] URL…
 * 검사: ellipse 원(50%)이 타원으로 찌그러짐 · radius 안쪽 반경 ≠ 바깥 반경 − 여백 ·
 *       fat 한 줄 버튼이 세로 40px 초과 · thin 버튼이 세로 32px 미만(히트 확장 없음) ·
 *       info ⓘ 가 글자 왼쪽/줄 밖에 있거나 세로 정렬이 어긋남 · wrap 버튼 글자 줄바꿈 · overflow 가로 넘침
 * --clicks 로 준 선택자만 누르고, 그 밖에는 읽기만 한다. --map 은 주소 앞부분을 로컬 폴더로 바꿔 배포 전에 잰다. */
const { chromium } = require('playwright');
const fs = require('fs');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i < 0 ? def : argv.splice(i, 2)[1]; };
const widths = opt('widths', '320').split(',').map(Number);
const follow = Number(opt('follow', '0'));
const out = opt('out', '');
const wait = Number(opt('wait', '2500'));
const shots = opt('shots', '');
const clicks = opt('clicks', '').split(';;').filter(Boolean);   // 눌러서 여는 화면: --clicks "선택자;;선택자"
const maps = opt('map', '').split(',').filter(Boolean).map((m) => m.split('=')); // 배포 전 확인: --map https://…/lets/=./
const TYPES = { css: 'text/css', js: 'text/javascript', html: 'text/html; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' };

function audit() {
  const issues = [], seen = new Set();
  const vw = document.documentElement.clientWidth;
  const label = (e) => {
    const c = typeof e.className === 'string' ? e.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (c ? '.' + c : '');
  };
  const add = (rule, e, msg) => {
    const key = rule + label(e);
    if (seen.has(key)) return; seen.add(key);
    issues.push({ rule, el: label(e), msg, text: (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 24) });
  };
  const visible = (e) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 3 && r.height > 3 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05;
  };
  const painted = (s) => {
    const m = s.backgroundColor.match(/[\d.]+/g) || [];
    return (m.length === 3 || (m.length > 3 && +m[3] > 0.02)) || s.backgroundImage !== 'none' ||
      (parseFloat(s.borderTopWidth) > 0 && !/, 0\)$|transparent/.test(s.borderTopColor) && s.borderTopStyle !== 'none');
  };
  const radius = (s, r) => {
    const v = s.borderTopLeftRadius.split(' ')[0];
    const px = v.endsWith('%') ? parseFloat(v) / 100 * Math.min(r.width, r.height) : parseFloat(v) || 0;
    return Math.min(px, Math.min(r.width, r.height) / 2);
  };
  const lines = (e) => {
    const tops = [];
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (!n.textContent.trim() || !visible(n.parentElement)) continue;
      const g = document.createRange(); g.selectNodeContents(n);
      for (const b of g.getClientRects()) if (b.width > 1 && !tops.some((t) => Math.abs(t - b.top) < b.height * 0.6)) tops.push(b.top);
    }
    return tops.length;
  };
  if (document.documentElement.scrollWidth > vw + 1) add('overflow', document.body, `가로 ${document.documentElement.scrollWidth}px > ${vw}px`);
  const all = [...document.body.querySelectorAll('*')].filter((e) => !(e instanceof SVGElement) && visible(e));
  for (const e of all) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect(), paint = painted(s);
    // 온오프 스위치·표의 칸은 버튼 모양 규칙 대상이 아니다
    const isBtn = e.matches('button,[role="button"],a[class*="btn"],a[class*="button"],summary') && !e.matches('.sw,[role="switch"],td,th');
    const n = Math.min(r.width, r.height), text = (e.innerText || '').trim();
    if (paint && s.borderTopLeftRadius.startsWith('50%') && Math.abs(r.width - r.height) > 1 && Math.max(r.width, r.height) < 120 && !e.matches('img,canvas'))
      add('ellipse', e, `${r.width.toFixed(0)}×${r.height.toFixed(0)}`);
    // 아이콘/한 글자 버튼이 정사각형이 아니고 캡슐처럼 찌그러진 경우
    else if (paint && isBtn && text.length <= 1 && radius(s, r) >= n / 2 - 0.5 && Math.abs(r.width - r.height) > 2 && Math.max(r.width, r.height) < 72)
      add('ellipse', e, `${r.width.toFixed(0)}×${r.height.toFixed(0)} (아이콘 버튼)`);
    if (isBtn && paint && text.length > 1) {
      const rows = lines(e);
      const card = /column/.test(s.flexDirection) || s.display === 'grid' && e.childElementCount > 1 || e.querySelector('img,h1,h2,h3,p,strong + span,b + small') || e.childElementCount > 3;
      if (rows === 1 && !card && vw < 720 && r.height > 40.5) add('fat', e, `세로 ${r.height.toFixed(0)}px · 가로 ${r.width.toFixed(0)}px`);
      if (rows === 1 && !card && vw < 720 && r.height < 28) {
        const a = getComputedStyle(e, '::after');
        if (a.content === 'none' || a.position !== 'absolute') add('thin', e, `세로 ${r.height.toFixed(0)}px · 히트 확장 없음`);
      }
      if (rows === 2 && text.length <= 14 && !card && !/column/.test(s.flexDirection) && !/\n/.test(text)) add('wrap', e, '버튼 글자가 두 줄');
    }
    if (paint && radius(s, r) > 0 && r.width > 14 && r.height > 14 && !['fixed', 'absolute'].includes(s.position)) {
      let p = e.parentElement, hop = 0;
      while (p && p !== document.body && hop++ < 4) {
        const ps = getComputedStyle(p), pr = p.getBoundingClientRect();
        if (painted(ps) && radius(ps, pr) > 0) {
          const b = parseFloat(ps.borderLeftWidth) || 0;
          const gx = Math.min(r.left - pr.left, pr.right - r.right) - b, gy = Math.min(r.top - pr.top, pr.bottom - r.bottom) - b;
          const ro = radius(ps, pr), ri = radius(s, r), gap = Math.max(gx, gy);
          const full = ri >= n / 2 - 0.6; // 바깥이 캡슐이면 안쪽 캡슐도 여백만큼 작아져 규칙과 같다
          if (gx >= 0 && gy >= 0 && gap < 12 && Math.abs(gx - gy) <= 4) {
            const want = Math.max(ro - (gx + gy) / 2, 0);
            if (Math.abs(ri - want) > 2.5 && !(full && want >= n / 2 - 2.5) && !(want < 4 && ri <= 4)) add('radius', e, `안 ${ri.toFixed(0)}px · 바깥 ${ro.toFixed(0)}px − 여백 ${((gx + gy) / 2).toFixed(0)}px = ${want.toFixed(0)}px (${label(p)})`);
          }
          break;
        }
        p = p.parentElement;
      }
    }
    const info = (/^[iⓘ]$/.test((e.textContent || '').trim()) || e.matches('.lds-info,[data-info]')) && !e.querySelector('*') && r.width < 48 && /button|span|i/i.test(e.tagName);
    if (info) {
      // 같은 줄(세로로 겹치는) 글자를 찾는다
      let host = e.parentElement, hit = null;
      for (let h = 0; host && h < 4 && !hit; h++, host = host.parentElement) {
        const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
        for (let t; (t = w.nextNode());) {
          if (e.contains(t) || !t.textContent.trim() || !visible(t.parentElement) || t.parentElement.closest('[role="tooltip"]')) continue;
          const g = document.createRange(); g.selectNodeContents(t);
          const bs = [...g.getClientRects()].filter((b) => b.width > 1), b = bs[bs.length - 1];
          if (b && b.bottom > r.top && b.top < r.bottom && (!hit || Math.abs(b.right - r.left) < Math.abs(hit.b.right - r.left)))
            hit = { b, fs: parseFloat(getComputedStyle(t.parentElement).fontSize) };
        }
      }
      // 입력칸 오른쪽에 붙은 ⓘ도 글자 옆으로 본다
      if (!hit) for (const f of document.querySelectorAll('input,select,textarea')) {
        const b = f.getBoundingClientRect();
        if (visible(f) && b.bottom > r.top && b.top < r.bottom && b.right <= r.left + 2) hit = { b };
      }
      if (!hit) add('info', e, '같은 줄에 글자가 없음');
      else if (hit.b.left >= r.right - 2) add('info', e, '글자 왼쪽에 있음');
    }
  }
  return issues;
}

(async () => {
  const browser = await chromium.launch();
  const report = [];
  await Promise.all(argv.map(async (start) => {
    const ctx = await browser.newContext({ viewport: { width: widths[0], height: 700 }, isMobile: widths[0] < 720, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
    for (const [from, dir] of maps) await ctx.route((u) => u.href.startsWith(from), async (route) => {
      let rel = decodeURIComponent(route.request().url().slice(from.length).split(/[?#]/)[0]);
      if (!rel || rel.endsWith('/')) rel += 'index.html';
      const file = require('path').join(dir, rel);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.continue();
      return route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[file.split('.').pop()] || 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } });
    });
    const page = await ctx.newPage();
    const queue = [start], done = new Set();
    while (queue.length && done.size <= follow) {
      const url = queue.shift(); if (done.has(url)) continue; done.add(url);
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(wait);
        for (const w of widths) {
          await page.setViewportSize({ width: w, height: w < 720 ? 700 : 900 });
          await page.waitForTimeout(300);
          for (const step of ['', ...(done.size === 1 ? clicks : [])]) {
            if (step) { await page.locator(step).first().click({ timeout: 4000 }).catch((e) => console.log(`!! 누르지 못함 ${step}: ${e.message.split('\n')[0]}`)); await page.waitForTimeout(wait); }
            report.push({ url: url + (step ? ' ▸ ' + step : ''), width: w, issues: await page.evaluate(audit) });
            if (shots) await page.screenshot({ path: `${shots}/${(url + step).replace(/https?:\/\//, '').replace(/[^\w.-]+/g, '_').slice(0, 90)}-${w}.png` });
          }
        }
        if (done.size === 1 && follow) {
          const base = new URL(start);
          const links = await page.$$eval('a[href]', (a) => a.map((x) => x.href));
          for (const l of new Set(links.map((x) => x.split('#')[0]))) {
            const u = new URL(l);
            if (u.origin === base.origin && u.pathname.startsWith(base.pathname.replace(/[^/]*$/, '')) && u.pathname !== base.pathname && !/\.(png|jpe?g|pdf|xml|json|zip)$/i.test(u.pathname) && !queue.some((q) => new URL(q).pathname === u.pathname)) queue.push(l);
          }
        }
      } catch (err) { report.push({ url, width: 0, error: String(err.message).split('\n')[0], issues: [] }); }
    }
    await ctx.close();
  }));
  await browser.close();
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 1));
  let total = 0;
  for (const p of report) {
    if (p.error) { console.log(`!! ${p.url} ${p.error}`); continue; }
    total += p.issues.length;
    console.log(`\n■ ${p.url} @${p.width} — ${p.issues.length}건`);
    for (const i of p.issues) console.log(`  [${i.rule}] ${i.el} "${i.text}" ${i.msg}`);
  }
  console.log(`\n합계 ${total}건`);
  process.exitCode = total ? 1 : 0;
})();
