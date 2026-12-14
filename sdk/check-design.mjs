#!/usr/bin/env node
// 디자인시스템 회귀 방지 검사 (2026-12-12, G19 · 2026-12-14 보완)
// 사용법: node check-design.mjs [루트] [--strict] [--self]
// 기본은 경고 모드(항상 exit 0, ::warning:: 출력), --strict면 위반 시 exit 1.
// --self는 lets 자체 검사다. 허브 링크는 면제하되 공유 배포 디렉터리(sdk/css/js)
// 안에서는 금지 규칙을 유지하고, 토큰 링크 대신 sdk/lds-tokens.css 실재를 검사한다.
// 검사: 1 허브 링크 2 12px 미만 글자 3 토큰 링크 존재 4 컨테이너 상한 5 미정의 변수(폴백 없는 var)
// 기하 예외: 위반과 같은 줄(또는 바로 앞 줄)에 사유를 적은
// `design-guard: allow min-font geometry: 사유` 주석이 있으면, 그 주석 1건당
// min-font 위반 1건만 면제한다. 사유가 없으면 면제하지 않는다.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';

const root = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? '.';
const strict = process.argv.includes('--strict');
const self = process.argv.includes('--self');
const rootName = basename(resolve(root));
const SKIP = new Set(['node_modules', '.git', '.github', 'dist', 'build', '.next', 'data', 'assets/data']);
const EXTS = new Set(['.html', '.css', '.js', '.jsx', '.ts', '.tsx', '.vue']);
const SHARED_DIRS = new Set(['sdk', 'css', 'js']);
// sdk/css/js/assets는 세그먼트 경계에서만 제외한다. sdk-foo 같은 이름은 위반으로 남는다.
const HUB_LINK = /pyw31337\.github\.io\/lets\/(?!(?:sdk|css|js|assets)(?![\w-])|me\.html(?![\w-]))[^\s"'<)]*/g;
const issues = [];
const add = (file, rule, msg) => issues.push({ file, rule, msg });

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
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
    for (const m of s.matchAll(HUB_LINK))
      add(rel, 'hub-link', `허브 링크 금지: ${m[0]}`);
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

walk(root);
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
    console.log(`  ${strict ? '::error' : '::warning'} file=${i.file}::${i.msg}`);
  if (list.length > 20) console.log(`  ... 외 ${list.length - 20}건`);
}
console.log(`\n총 ${issues.length}건 (${strict ? 'strict' : 'warning'} 모드)`);
process.exit(strict && issues.length ? 1 : 0);
