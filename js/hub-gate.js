/* 렛츠허브 진입 잠금 — 관리자 구글 계정으로 로그인해야 화면이 열립니다.
 * 로그인과 본인 확인은 lets-account 서버(/auth/google · /auth/me)가 합니다.
 * 정적 사이트의 '화면 잠금'입니다. 허브가 읽는 data/*.json 은 공개 파일 그대로이고,
 * 서비스 실행·중지는 이 잠금과 별개로 제어 게이트웨이의 HUB_CONTROL_KEY 가 막습니다.
 * 허브의 모든 HTML(index·handoff·monitor·pulse·showcase)이 이 파일을 가장 먼저 불러옵니다.
 */
(function () {
  "use strict";
  var OWNER_ID = "u_lGhM8EzC4sMfOL";   // lets-account 의 관리자 계정 ID(구글 로그인 전용)
  var API = "https://lets-account.pages.dev";
  var K_TOKEN = "lets.auth.token.v1";  // lets-auth.js 와 같은 세션 토큰
  var K_SESS = "lh_hub_session_v2", TTL = 8 * 3600 * 1000;
  var root = document.documentElement;

  function token() {
    try { return JSON.parse(localStorage.getItem(K_TOKEN) || "null"); } catch (e) { return null; }
  }

  // 구글 로그인에서 돌아온 경우: #lets-auth?token=…
  var failed = "";
  if ((location.hash || "").indexOf("#lets-auth?") === 0) {
    var q = new URLSearchParams(location.hash.split("?")[1] || "");
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* 무시 */ }
    if (q.get("token")) { try { localStorage.setItem(K_TOKEN, JSON.stringify(q.get("token"))); } catch (e) { /* 저장 불가 */ } }
    else failed = q.get("error") === "cancelled" ? "로그인을 취소했어요." : "로그인에 실패했어요. 다시 시도해 주세요.";
  }

  // 이 탭에서 이미 확인한 토큰이면 바로 연다. 로그아웃하거나 토큰이 바뀌면 다시 확인한다.
  try {
    var s = JSON.parse(sessionStorage.getItem(K_SESS) || "null");
    if (s && s.k && s.k === token() && Date.now() - s.t < TTL) return;
  } catch (e) { /* 다시 확인 */ }

  // 확인되기 전까지 본문을 보이지 않게 한다(깜빡임 없이 즉시 적용).
  var style = document.createElement("style");
  style.id = "lh-gate-style";
  style.textContent = "html.lh-locked body > *:not(#lh-gate){visibility:hidden!important}html.lh-locked,html.lh-locked body{overflow:hidden!important}"
    + "#lh-gate{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:var(--lds-canvas-1,#f1f5f9);font-family:'Pretendard Variable',Pretendard,system-ui,sans-serif;color:var(--text-primary,#0f172a)}"
    + "#lh-gate .card{width:min(420px,100%);background:var(--lds-surface-1,#fff);border-radius:20px;padding:40px 36px 28px;box-shadow:0 30px 70px -40px rgba(15,23,42,.4)}"
    + "#lh-gate .eyebrow{font-size:13px;font-weight:700;color:var(--lds-accent,#1d4ed8)}"
    + "#lh-gate h1{font-size:26px;line-height:1.35;letter-spacing:-.045em;margin:12px 0 24px;font-weight:800}"
    + "#lh-gate button{width:100%;height:50px;border-radius:999px;border:0;background:var(--text-primary,#0f172a);color:var(--lds-canvas-1,#fff);font:inherit;font-weight:700;font-size:15px;cursor:pointer}"
    + "#lh-gate button:disabled{opacity:.5;cursor:default}"
    + "#lh-gate .msg{min-height:20px;margin-top:12px;font-size:13px;color:var(--negative,#b42318);font-weight:600}"
    + "#lh-gate .note{font-size:12.5px;color:var(--text-muted,#64748b);line-height:1.65;margin-top:8px;padding-top:16px;border-top:1px solid var(--border-subtle,#e2e8f0)}";
  document.head.appendChild(style);
  root.classList.add("lh-locked");

  var msg, btn;
  function say(t) { if (msg) msg.textContent = t; }

  function unlock(k) {
    try { sessionStorage.setItem(K_SESS, JSON.stringify({ t: Date.now(), k: k })); } catch (e) { /* 저장 불가 */ }
    root.classList.remove("lh-locked");
    var gate = document.getElementById("lh-gate");
    if (gate) gate.remove();
    style.remove();
  }

  function check() {
    var k = token();
    if (!k) { say(failed); return; }
    btn.disabled = true;
    say("");
    fetch(API + "/auth/me", { headers: { Authorization: "Bearer " + k }, cache: "no-store" })
      .then(function (r) {
        if (r.status === 401) return null;
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (j) {
        btn.disabled = false;
        if (j && j.user && j.user.id === OWNER_ID) unlock(k);
        else say(j && j.user ? "관리자 계정이 아니에요. 다른 구글 계정으로 로그인해 주세요." : "로그인이 만료됐어요. 다시 로그인해 주세요.");
      })
      .catch(function () { btn.disabled = false; say("계정 서버에 연결하지 못했어요. 새로고침해 주세요."); });
  }

  function mount() {
    var gate = document.createElement("div");
    gate.id = "lh-gate";
    gate.innerHTML = '<section class="card" aria-labelledby="lhTitle"><p class="eyebrow">Let\'s 마스터 허브</p>'
      + '<h1 id="lhTitle">관리자만 들어갈 수<br>있어요</h1>'
      + '<button type="button" id="lhBtn">Google 계정으로 로그인</button>'
      + '<p class="msg" id="lhMsg" role="alert" aria-live="polite"></p>'
      + '<p class="note">화면 잠금이에요. 허브가 읽는 운영 데이터 파일은 공개 주소 그대로이고, 실행·중지에는 제어 키가 따로 필요해요.</p></section>';
    document.body.appendChild(gate);
    msg = gate.querySelector("#lhMsg");
    btn = gate.querySelector("#lhBtn");
    btn.addEventListener("click", function () {
      location.href = API + "/auth/google?redirect=" + encodeURIComponent(location.origin + location.pathname + location.search);
    });
    check();
  }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
