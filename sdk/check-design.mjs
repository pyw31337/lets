#!/usr/bin/env node
// 디자인시스템 회귀 방지 검사 (2026-12-12, G19)
// 사용법: node check-design.mjs [루트] [--strict]
// 기본은 경고 모드(항상 exit 0, ::warning:: 출력), --strict면 위반 시 exit 1.
// 검사: 1 허브 링크 2 12px 미만 글자 3 토큰 링크 존재 4 컨테이너 상한 5 미정의 변수(폴백 없는 var)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const root = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '.';
const strict = process.argv.includes('--strict');
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'data', 'assets/data']);
const EXTS = new Set(['.html', '.css', '.js', '.jsx', '.ts', '.tsx', '.vue']);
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

const definedVars = new Set();
const usedVars = []; // {file, name}
let hasTokenLink = false;

function check(file) {
  const s = readFileSync(file, 'utf8');
  const rel = file.slice(root.length).replace(/^\//, '');

  // 1. 허브 링크 금지 (sdk 자산·마이페이지 제외)
  for (const m of s.matchAll(/pyw31337\.github\.io\/lets\/(?!sdk\/|css\/|js\/|me\.html)[^\s"'<)]*/g))
    add(rel, 'hub-link', `허브 링크 금지: ${m[0]}`);

  // 3. 토큰 링크 존재 (진입 HTML에서 발견하면 기록)
  if (s.includes('lds-tokens.css')) hasTokenLink = true;

  if (extname(file) === '.css' || s.includes('<style')) {
    // 2. 12px 미만 font-size (0 제외, clamp 하한 포함)
    for (const m of s.matchAll(/font-size\s*:\s*(?:clamp\(\s*)?([0-9]+(?:\.[0-9]+)?)px/g)) {
      const v = parseFloat(m[1]);
      if (v > 0 && v < 12) add(rel, 'min-font', `12px 미만 글자: ${m[0]}`);
    }
    // 4. 컨테이너 상한: max-width 1320px 초과 리터럴
    for (const m of s.matchAll(/max-width\s*:\s*([0-9]+)px/g)) {
      if (parseInt(m[1]) > 1320) add(rel, 'container', `컨테이너 상한 초과: ${m[0]}`);
    }
    // 5. 변수 정의/사용 수집
    for (const m of s.matchAll(/(--[\w-]+)\s*:/g)) definedVars.add(m[1]);
    for (const m of s.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) usedVars.push({ file: rel, name: m[1] });
  }
}

walk(root);
if (!hasTokenLink) add('(repo)', 'token-link', 'lds-tokens.css 링크가 없음');
const seenVar = new Set();
for (const u of usedVars)
  if (!definedVars.has(u.name) && !u.name.startsWith('--lds-') && !seenVar.has(u.name)) {
    seenVar.add(u.name);
    add(u.file, 'undefined-var', `미정의 변수 참조(폴백 없음): var(${u.name})`);
  }

const byRule = {};
for (const i of issues) (byRule[i.rule] ??= []).push(i);
for (const [rule, list] of Object.entries(byRule)) {
  console.log(`\n[${rule}] ${list.length}건`);
  for (const i of list.slice(0, 20)) console.log(`  ${strict ? '::error' : '::warning'} file=${i.file}::${i.msg}`);
  if (list.length > 20) console.log(`  ... 외 ${list.length - 20}건`);
}
console.log(`\n총 ${issues.length}건 (${strict ? 'strict' : 'warning'} 모드)`);
process.exit(strict && issues.length ? 1 : 0);
