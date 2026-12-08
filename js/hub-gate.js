/* 렛츠허브 진입 화면 잠금 — 브라우저 안에서만 동작하는 '화면 잠금'입니다.
 * 서버 없는 정적 사이트라 진짜 인증이 아닙니다(허브가 읽는 data/*.json 은 공개 파일 그대로입니다).
 * 비밀번호 원문은 어디에도 저장하지 않고 PBKDF2-SHA256(WebCrypto) 해시만 비교합니다.
 *  - 로그인 유지: sessionStorage (탭을 닫으면 해제, 최대 8시간) · 3회 이상 틀리면 대기 시간이 늘어납니다.
 * 허브의 모든 HTML(index·handoff·pulse·showcase)이 이 파일을 가장 먼저 불러옵니다.
 */
(function () {
  "use strict";
  var DEFAULT = { salt: "681e28c5285f3324178d9af588dafad1", iter: 150000, hash: "2741bf8cf3cc908a1ed85347fddaac9fad393f2e81e6f3aefbc3c52d51635716" };
  var K_SESS = "lh_hub_session_v1", K_FAIL = "lh_hub_fail_v1", TTL = 8 * 3600 * 1000;
  var root = document.documentElement;

  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function unhex(s) { var a = new Uint8Array(s.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(s.substr(i * 2, 2), 16); return a; }
  function same(a, b) { if (a.length !== b.length) return false; var r = 0; for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
  // 3회 이상 틀리면 마지막 실패 시각 기준으로 잠깐(2·4·8…최대 60초) 쉰다. 시간이 지나면 풀린다(예전엔 횟수만 봐서 영구 잠김이었다).
  function wait() {
    var f = parseInt(sessionStorage.getItem(K_FAIL) || "0", 10), t = parseInt(sessionStorage.getItem(K_FAIL + "_t") || "0", 10);
    if (f < 3) return 0;
    return Math.max(0, Math.ceil((t + Math.min(60, Math.pow(2, f - 2)) * 1000 - Date.now()) / 1000));
  }
  function unlocked() {
    try { var s = JSON.parse(sessionStorage.getItem(K_SESS) || "null"); return !!(s && Date.now() - s.t < TTL); } catch (e) { return false; }
  }
  async function derive(pw) {
    var key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unhex(DEFAULT.salt), iterations: DEFAULT.iter }, key, 256));
  }

  if (unlocked()) return;

  // 잠겨 있는 동안 본문을 보이지 않게 한다(깜빡임 없이 즉시 적용).
  var style = document.createElement("style");
  style.id = "lh-gate-style";
  style.textContent = "html.lh-locked body > *:not(#lh-gate){visibility:hidden!important}html.lh-locked,html.lh-locked body{overflow:hidden!important}"
    + "#lh-gate{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:var(--lds-canvas-1,#f1f5f9);font-family:'Pretendard Variable',Pretendard,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;color:var(--text-primary,#0f172a)}"
    + "#lh-gate .card{width:min(420px,100%);background:var(--lds-surface-1,#fff);border-radius:20px;padding:40px 36px 28px;box-shadow:0 30px 70px -40px rgba(15,23,42,.4)}"
    + "#lh-gate .eyebrow{font-size:13px;font-weight:700;color:var(--lds-accent,#1d4ed8)}"
    + "#lh-gate h1{font-size:26px;line-height:1.35;letter-spacing:-.045em;margin:12px 0 24px;font-weight:800}"
    + "#lh-gate form{display:grid;gap:12px}"
    + "#lh-gate input{height:52px;border:1.5px solid var(--border-subtle,#e2e8f0);border-radius:12px;padding:0 16px;font:inherit;font-size:17px;letter-spacing:.2em;background:var(--lds-surface-1,#fff);color:var(--text-primary,#0f172a);width:100%}"
    + "#lh-gate input:focus{outline:none;border-color:var(--lds-accent,#1d4ed8)}"
    + "#lh-gate button{height:48px;border-radius:999px;border:0;background:var(--text-primary,#0f172a);color:var(--lds-canvas-1,#fff);font:inherit;font-weight:700;font-size:15px;cursor:pointer}"
    + "#lh-gate button:disabled{opacity:.5;cursor:default}"
    + "#lh-gate .msg{min-height:20px;font-size:13px;color:var(--negative,#b42318);font-weight:600}"
    + "#lh-gate .note{font-size:12.5px;color:var(--text-muted,#64748b);line-height:1.65;margin-top:16px;padding-top:16px;border-top:1px solid var(--border-subtle,#e2e8f0)}";
  document.head.appendChild(style);
  root.classList.add("lh-locked");

  function mount() {
    var gate = document.createElement("div");
    gate.id = "lh-gate";
    gate.innerHTML = '<section class="card" aria-labelledby="lhTitle"><p class="eyebrow">Let\'s 마스터 허브</p>'
      + '<h1 id="lhTitle">허브에 들어가려면<br>비밀번호가 필요해요</h1>'
      + '<form id="lhForm" autocomplete="off"><label style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)" for="lhPw">비밀번호</label>'
      + '<input id="lhPw" type="password" inputmode="numeric" autocomplete="current-password" placeholder="비밀번호" required autofocus>'
      + '<button type="submit" id="lhBtn">들어가기</button><p class="msg" id="lhMsg" role="alert" aria-live="polite"></p></form>'
      + '<p class="note">브라우저 안의 화면 잠금이에요(서버 인증이 아니에요). 허브가 읽는 운영 데이터 파일은 공개 주소 그대로이고, 이 화면에는 비밀값이 없어요.</p></section>';
    document.body.appendChild(gate);
    var msg = gate.querySelector("#lhMsg"), btn = gate.querySelector("#lhBtn"), input = gate.querySelector("#lhPw");
    if (!(window.crypto && crypto.subtle)) { msg.textContent = "이 브라우저는 보안 연결(HTTPS)에서만 열 수 있어요."; btn.disabled = true; }
    gate.querySelector("#lhForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      if (wait() > 0) { msg.textContent = wait() + "초 뒤에 다시 시도해 주세요."; return; }
      btn.disabled = true;
      var ok = same(await derive(String(input.value || "")), DEFAULT.hash);
      btn.disabled = false;
      if (ok) {
        sessionStorage.setItem(K_SESS, JSON.stringify({ t: Date.now() }));
        sessionStorage.removeItem(K_FAIL); sessionStorage.removeItem(K_FAIL + "_t");
        root.classList.remove("lh-locked");
        gate.remove();
        style.remove();
      } else {
        sessionStorage.setItem(K_FAIL, String(parseInt(sessionStorage.getItem(K_FAIL) || "0", 10) + 1)); sessionStorage.setItem(K_FAIL + "_t", String(Date.now()));
        msg.textContent = wait() ? wait() + "초 뒤에 다시 시도해 주세요." : "비밀번호가 맞지 않아요.";
        input.select();
      }
    });
    input.focus();
  }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
