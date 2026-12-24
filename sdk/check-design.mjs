#!/usr/bin/env node
// 디자인시스템 회귀 방지 검사 (2026-12-12, G19 · 2026-12-14 보완 · 2026-12-15 제외 선언)
// 사용법: node check-design.mjs [루트] [--self] [--strict|--warn]
// 기본은 위반 시 exit 1. --warn은 로컬 진단 전용이다.
// --self는 lets 자체 검사다. 허브 링크는 면제하되 공유 배포 디렉터리(sdk/css/js)
// 안에서는 금지 규칙을 유지하고, 토큰 링크 대신 sdk/lds-tokens.css 실재를 검사한다.
// 검사: 1 허브 링크 2 12px 미만 글자 3 토큰 링크 존재 4 컨테이너 상한 5 미정의 변수(폴백 없는 var)
// 기하 예외: 위반과 같은 줄(또는 바로 앞 줄)에 사유를 적은
// `design-guard: allow min-font geometry: 사유` 주석이 있으면, 그 주석 1건당
// min-font 위반 1건만 면제한다. 사유가 없으면 면제하지 않는다.
// 제외 선언: 검사 루트의 .design-guard.json에 아래처럼 선언한 경로만 검사에서 뺀다.
//   {"exclude": [{"path": "vendor/foo", "kind": "vendor", "reason": "사유"}]}
// kind는 generated(생성)·legacy(레거시)·vendor(벤더)만 허용하고, 사유가 있어야 한다.
// path는 루트 안의 상대 경로(파일 또는 디렉터리, 하위 경로 포함)만 허용한다.
// 루트 자체(".", "./", "*", "**" 등), 절대 경로, ".." 탈출, 글로브 패턴은 원본
// 일괄 제외로 보고 거부한다. 거부된 선언은 제외로 적용하지 않고 선언 오류로 보고한다.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';

const root = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? '.';
const strict = !process.argv.includes('--warn'); const strictCommon = process.argv.includes('--strict-common'); const RULE_SEVERITY = { 'hub-link': 'block', 'letsview-login': 'block', 'exclude-config': 'block', 'min-font': 'legacy', 'container': 'legacy', 'token-link': 'legacy', 'undefined-var': 'legacy', 'common-sdk-missing': 'warn', 'native-dialog': 'warn', 'native-date-input': 'warn', 'native-control': 'warn', 'hscroll': 'warn', 'capsule-box': 'warn', 'mypage-order': 'warn', 'chart-tooltip': 'warn', 'undo-toast': 'warn' }; const severityOf = (rule) => RULE_SEVERITY[rule] ?? 'legacy'; const isBlocking = (issue) => { const sev = severityOf(issue.rule); if (sev === 'block') return true; if (sev === 'warn') return strictCommon; return strict; };
const self = process.argv.includes('--self');
const rootName = basename(resolve(root));
const SKIP = new Set(['node_modules', '.git', '.github', 'dist', 'build', '.next', 'data', 'assets/data']);
const EXTS = new Set(['.html', '.css', '.js', '.jsx', '.ts', '.tsx', '.vue']);
const SHARED_DIRS = new Set(['sdk', 'css', 'js']);
// Shared SDK asset-base constants are not navigation links; ordinary hub links remain guarded.
const SDK_BASE_FILES = new Set(['sdk/lets-auth.js', 'sdk/legacy-lds-controls-stub.js']);
// sdk/css/js/assets는 세그먼트 경계에서만 제외한다. sdk-foo 같은 이름은 위반으로 남는다.
const HUB_LINK = /pyw31337\.github\.io\/lets\/(?!(?:sdk|css|js|assets)(?![\w-])|me\.html(?![\w-]))[^\s"'<)]*/g;
const issues = [];
const add = (file, rule, msg) => issues.push({ file, rule, msg });

const EXCLUDE_KINDS = new Set(['generated', 'legacy', 'vendor']);
const CONFIG_FILE = '.design-guard.json';

// .design-guard.json 제외 선언을 읽어 검증한다. 유효한 선언의 경로만 돌려주고,
// 잘못된 선언은 exclude-config 위반으로 보고하되 제외로는 적용하지 않는다.
function loadExclusions() {
  const configPath = join(root, CONFIG_FILE);
  if (!existsSync(configPath)) return [];
  let config;
  try {
    config = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (e) {
    add(CONFIG_FILE, 'exclude-config', `제외 선언 JSON 파싱 실패: ${e.message}`);
    return [];
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    add(CONFIG_FILE, 'exclude-config', '제외 선언 최상위는 객체여야 함');
    return [];
  }
  for (const key of Object.keys(config)) {
    if (key !== 'exclude')
      add(CONFIG_FILE, 'exclude-config', `알 수 없는 선언 키: ${key} (exclude만 허용)`);
  }
  if (config.exclude === undefined) return [];
  if (!Array.isArray(config.exclude)) {
    add(CONFIG_FILE, 'exclude-config', 'exclude는 배열이어야 함');
    return [];
  }
  const exclusions = new Set();
  config.exclude.forEach((entry, i) => {
    const label = `exclude[${i}]`;
    const reject = (msg) => add(CONFIG_FILE, 'exclude-config', `${label} 거부: ${msg}`);
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      reject('선언은 {path, kind, reason} 객체여야 함');
      return;
    }
    const unknown = Object.keys(entry).filter((k) => !['path', 'kind', 'reason'].includes(k));
    if (unknown.length) {
      reject(`알 수 없는 키: ${unknown.join(', ')}`);
      return;
    }
    if (!EXCLUDE_KINDS.has(entry.kind)) {
      reject(
        `kind는 generated·legacy·vendor 중 하나여야 함 (받은 값: ${JSON.stringify(entry.kind ?? null)})`,
      );
      return;
    }
    if (typeof entry.reason !== 'string' || !/[\p{L}\p{N}]/u.test(entry.reason)) {
      reject('사유(reason)가 필요함');
      return;
    }
    if (typeof entry.path !== 'string' || !entry.path.trim()) {
      reject('경로(path)가 필요함');
      return;
    }
    const raw = entry.path.trim();
    // 루트 자체·절대 경로·글로브는 원본 일괄 제외이므로 거부한다.
    if (raw.startsWith('/') || raw.startsWith('\\') || /^[a-zA-Z]:/.test(raw)) {
      reject(`절대 경로는 제외할 수 없음: ${raw}`);
      return;
    }
    if (/[*?[\]{}]/.test(raw)) {
      reject(`글로브 패턴은 일괄 제외라 거부함: ${raw}`);
      return;
    }
    const segments = raw
      .replaceAll('\\', '/')
      .split('/')
      .filter((s) => s && s !== '.');
    if (!segments.length) {
      reject(`검사 루트 자체는 일괄 제외할 수 없음: ${raw}`);
      return;
    }
    if (segments.includes('..')) {
      reject(`검사 루트 밖 경로는 제외할 수 없음: ${raw}`);
      return;
    }
    const path = segments.join('/');
    if (path === CONFIG_FILE) {
      reject('선언 파일 자체는 제외할 수 없음');
      return;
    }
    exclusions.add(path);
  });
  return [...exclusions];
}
const exclusions = loadExclusions();
const isExcluded = (rel) =>
  exclusions.some((p) => rel === p || rel.startsWith(`${p}/`));

function isSharedSdkBase(rel, source, match) {
  if (!SDK_BASE_FILES.has(rel) || match[0] !== 'pyw31337.github.io/lets/') return false;
  const start = source.lastIndexOf('\n', match.index) + 1;
  const end = source.indexOf('\n', match.index);
  const line = source.slice(start, end < 0 ? undefined : end);
  return /\bvar\s+B\s*=\s*['"]https:\/\/pyw31337\.github\.io\/lets\/['"]/.test(line);
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const rel = relative(root, p).split(sep).join('/');
    if (isExcluded(rel)) continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (EXTS.has(extname(name)) && st.size < 2_000_000) check(p);
  }
}

// @media/@container/@supports 프렐류드(조건부)는 선언이 아니므로, 길이와 줄바꿈을
// 유지한 채 공백으로 마스킹해 프렐류드 속 max-width/font-size 등이 오탐되지 않게 한다.
function maskAtRulePreludes(s) {
  return s.replace(/@(media|container|supports)\b[^{;}]*/gi, (prelude) =>
    prelude.replace(/[^\n]/g, ' '),
  );
}

function geometryAllowances(s) {
  const allowances = [];
  s.split('\n').forEach((line, lineIndex) => {
    for (const m of line.matchAll(/design-guard:\s*allow\s+min-font\s+geometry:((?:(?!\*\/|-->).)*)/g)) {
      // 사유(문자·숫자)가 있어야만 면제권을 준다.
      if (/[\p{L}\p{N}]/u.test(m[1])) allowances.push({ line: lineIndex, used: false });
    }
  });
  return allowances;
}

function hubLinkAllowances(s) {
  const allowances = [];
  s.split('\n').forEach((line, lineIndex) => {
    for (const m of line.matchAll(/design-guard:\s*allow\s+hub-link:([^\n]*)/g)) {
      if (/[\p{L}\p{N}]/u.test(m[1])) allowances.push({ line: lineIndex, used: false });
    }
  });
  return allowances;
}

const definedVars = new Set();
const usedVars = []; // {file, name}
let hasTokenLink = false;

function check(file) {
  const s = readFileSync(file, 'utf8');
  const rel = relative(root, file).split(sep).join('/');

  // 1. 허브 링크 금지 (sdk/css/js/assets 자산·마이페이지 제외)
  // --self에서는 면제하되, 공유 배포 디렉터리 안에서는 규칙을 유지한다.
  const topSegment = rel.split('/')[0];
  const hubLinkApplies = !self || SHARED_DIRS.has(topSegment) || SHARED_DIRS.has(rootName);
  if (hubLinkApplies) {
    const allowances = hubLinkAllowances(s);
    for (const m of s.matchAll(HUB_LINK)) {
      if (isSharedSdkBase(rel, s, m)) continue;
      const line = s.slice(0, m.index).split('\n').length - 1;
      const allowance = allowances.find((a) => !a.used && (a.line === line || a.line === line - 1));
      if (allowance) allowance.used = true;
      else add(rel, 'hub-link', `허브 링크 금지: ${m[0]}`);
    }
  }

  // 3. 토큰 링크 존재 (진입 HTML에서 발견하면 기록)
  if (s.includes('lds-tokens.css')) hasTokenLink = true;

  if (extname(file) === '.css' || s.includes('<style')) {
    const css = maskAtRulePreludes(s);
    const allowances = geometryAllowances(s);
    const lineOf = (index) => css.slice(0, index).split('\n').length - 1;

    // 2. 12px 미만 font-size (0 제외, clamp 하한 포함)
    for (const m of css.matchAll(/font-size\s*:\s*(?:clamp\(\s*)?([0-9]+(?:\.[0-9]+)?)px/g)) {
      const v = parseFloat(m[1]);
      if (!(v > 0 && v < 12)) continue;
      const line = lineOf(m.index);
      const allowance = allowances.find(
        (a) => !a.used && (a.line === line || a.line === line - 1),
      );
      if (allowance) allowance.used = true; // 주석 1건당 1건만 면제
      else add(rel, 'min-font', `12px 미만 글자: ${m[0]}`);
    }

    // 4. 컨테이너 상한: max-width 1320px 초과 리터럴
    for (const m of css.matchAll(/max-width\s*:\s*([0-9]+)px/g)) {
      if (parseInt(m[1]) > 1320) add(rel, 'container', `컨테이너 상한 초과: ${m[0]}`);
    }

    // 5. 변수 정의/사용 수집
    for (const m of css.matchAll(/(--[\w-]+)\s*:/g)) definedVars.add(m[1]);
    for (const m of css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) usedVars.push({ file: rel, name: m[1] });
  }
}

walk(root); checkCommonRules();
if (self) {
  // lets 자체 검사에서는 링크 문구가 아니라 토큰 파일 실재를 본다.
  const tokenFiles = [join(root, 'sdk', 'lds-tokens.css')];
  if (rootName === 'sdk') tokenFiles.push(join(root, 'lds-tokens.css'));
  if (!tokenFiles.some((p) => existsSync(p)))
    add('(repo)', 'token-link', 'sdk/lds-tokens.css 토큰 파일이 없음');
} else if (!hasTokenLink) {
  add('(repo)', 'token-link', 'lds-tokens.css 링크가 없음');
}
const seenVar = new Set();
for (const u of usedVars) {
  if (!definedVars.has(u.name) && !u.name.startsWith('--lds-') && !seenVar.has(u.name)) {
    seenVar.add(u.name);
    add(u.file, 'undefined-var', `미정의 변수 참조(폴백 없음): var(${u.name})`);
  }
}

const byRule = {};
for (const i of issues) (byRule[i.rule] ??= []).push(i);
for (const [rule, list] of Object.entries(byRule)) {
  console.log(`\n[${rule}] ${list.length}건`);
  for (const i of list.slice(0, 20))
    console.log(`  ${isBlocking(i) ? '::error' : '::warning'} file=${i.file}::[${severityOf(i.rule)}] ${i.msg}`);
  if (list.length > 20) console.log(`  ... 외 ${list.length - 20}건`);
}
if (exclusions.length)
  console.log(`\n제외 선언 ${exclusions.length}건 적용: ${exclusions.join(', ')}`);
console.log(`\n총 ${issues.length}건 (${strict ? 'strict' : 'warning'} 모드)`);
const blocking = issues.filter(isBlocking); console.log(`차단 ${blocking.length}건 · 경고 ${issues.length - blocking.length}건 (block 규칙은 --warn에서도 차단, warn 규칙은 --strict-common에서 차단)`); process.exit(blocking.length ? 1 : 0);
// §29·§30 공통 규칙 전파 검사 (2026-12-24). 함수 선언은 호이스팅되어 위 walk 직후 호출된다.
// 신규 규칙은 warn으로 시작해 기존 위반을 CI 로그에 드러내고, 0건이 된 서비스는
// --strict-common으로 승격한다. 하드 규칙(허브 링크·렛츠뷰 로그인)은 block이다.
// 예외: 같은 줄/앞줄에 `design-guard: allow <rule>: 사유` 주석 (1건당 1건).
function checkCommonRules() {
  const files = [];
  const collect = (dir) => {
    let entries;
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (SKIP.has(name)) continue;
      const full = join(dir, name);
      const rel = relative(root, full).split(sep).join('/');
      if (SKIP.has(rel) || isExcluded(rel)) continue;
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) collect(full);
      else if (EXTS.has(extname(name))) files.push({ full, rel });
    }
  };
  collect(root);
  const allowed = (src, rule, index) => {
    const line = src.slice(0, index).split('\n').length - 1;
    const lines = src.split('\n');
    const re = new RegExp('design-guard:\\s*allow\\s+' + rule + ':\\s*\\S');
    return re.test(lines[line] || '') || re.test(lines[line - 1] || '');
  };
  const scan = (rel, src, rule, re, msg) => {
    for (const m of src.matchAll(re)) {
      if (!allowed(src, rule, m.index)) add(rel, rule, `${msg}: ${m[0].slice(0, 80)}`);
    }
  };
  for (const { full, rel } of files) {
    let s;
    try { s = readFileSync(full, 'utf8'); } catch { continue; }
    const ext = extname(rel);
    const top = rel.split('/')[0];
    const shared = SHARED_DIRS.has(top);
    // 렛츠뷰(cctv)는 로그인 없이 쓰는 도구형 서비스 — 계정 바/로그인 노출 금지 (block)
    const isLetsview = rootName === 'cctv' || /data-lets-app=["']cctv["']/.test(s) || /<title>[^<]*렛츠뷰/.test(s);
    if (isLetsview && ext === '.html') {
      if (/lets-auth\.js/.test(s) && !/data-lets-noaccount/.test(s))
        add(rel, 'letsview-login', '렛츠뷰는 로그인 금지: lets-auth.js를 쓰면 data-lets-noaccount 필수');
      scan(rel, s, 'letsview-login', /data-lets-login|class=["'][^"']*login-btn/g, '렛츠뷰 로그인 UI 금지');
    }
    if (shared) continue; // 공통 SDK 자체 구현은 서비스 화면 규칙 대상이 아니다
    // 진입 HTML마다 공통 SDK 전파 확인 (저장소에 토큰 링크 1개로 통과하던 빈틈)
    if (ext === '.html' && /<\/html>|<body[\s>]/.test(s)) {
      const hasCommon = /lets-auth\.js|lds-base\.css|lds-common\.css/.test(s);
      if (!hasCommon)
        add(rel, 'common-sdk-missing', '진입 HTML에 공통 SDK(lets-auth.js/lds-base.css/lds-common.css) 없음 — §29 규칙 미전파');
    }
    if (ext !== '.css') {
      scan(rel, s, 'native-dialog', /(?<![\w$.])(?:alert|confirm|prompt)\s*\(/g, '시스템 다이얼로그 금지(§30) LdsControls 사용');
      scan(rel, s, 'native-date-input', /<input[^>]+type=["'](?:date|datetime-local|time|month|week)["']/g, '네이티브 날짜/시간 입력 금지(§30) LdsDate 사용');
      scan(rel, s, 'native-control', /data-lds-native/g, '네이티브 컨트롤 예외(data-lds-native) 사용 — 커스텀 컨트롤(§29-7) 원칙 위반');
      if (/chart|graph/i.test(s) && /tooltip/i.test(s) && !/LdsChartTooltip|lds-chart-tooltip/.test(s))
        add(rel, 'chart-tooltip', '차트 툴팁은 공통 LdsChartTooltip/lds-chart-tooltip 사용(§29-6)');
      if (/class=["'][^"']*\btoast\b/.test(s) && !/undoToast|LdsUndoToast/.test(s))
        add(rel, 'undo-toast', '토스트는 공통 undoToast/LdsUndoToast 사용(§29-5)');
    }
    if (ext === '.css' || s.includes('<style')) {
      scan(rel, s, 'hscroll', /overflow-x\s*:\s*(?:auto|scroll)/g, '가로 스크롤 금지(§29-1) §26 끌기 줄만 허용');
      for (const m of s.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1]; const body = m[2];
        if (/(?:toast|banner|card|panel|modal|sheet)/i.test(sel) && /border-radius\s*:\s*(?:[5-9]\d|\d{3,})px/.test(body) && !allowed(s, 'capsule-box', m.index))
          add(rel, 'capsule-box', `여러 줄 박스는 둥근 박스(§29-8) 캡슐 반경 금지: ${sel.trim().slice(0, 60)}`);
        if (/lauth-slot|data-lets-mypage|mypage/i.test(sel) && /(?:margin-left\s*:\s*0|order\s*:\s*-?\d{1,2}\b)/.test(body) && !allowed(s, 'mypage-order', m.index))
          add(rel, 'mypage-order', `마이페이지는 머리말 우측 끝(§29-4) margin-left:auto·order:999 덮어쓰기 금지: ${sel.trim().slice(0, 60)}`);
        if (/(?:select|checkbox|radio)/i.test(sel) && /appearance\s*:\s*auto/.test(body) && !allowed(s, 'native-control', m.index))
          add(rel, 'native-control', `커스텀 컨트롤(§29-7) appearance:auto 금지: ${sel.trim().slice(0, 60)}`);
      }
    }
  }
}
