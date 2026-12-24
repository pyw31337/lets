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
  /* 2026-12-19: 게이트 화면에 머리말(로고·공개 메뉴)과 꼬리말(렛츠 서비스)을 둔다 — 방문자가 무엇인지·어디로 가는지 알 수 있게(§13.1/§14/§16) */
  style.textContent = "html.lh-locked body > *:not(#lh-gate){visibility:hidden!important}html.lh-locked,html.lh-locked body{overflow:hidden!important}"
    + "#lh-gate{position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;overflow-y:auto;background:var(--lds-canvas-1,#f1f5f9);font-family:'Pretendard Variable',Pretendard,system-ui,sans-serif;color:var(--text-primary,#0f172a)}"
    + "#lh-gate .g-head{flex:none;display:flex;align-items:center;gap:12px;padding:10px 24px;background:#fff;border-bottom:1px solid #e2e8f0}"
    + "#lh-gate .g-brand{display:inline-flex;align-items:center;gap:8px;min-height:44px;text-decoration:none;color:#0f172a;font-weight:800;font-size:17px;letter-spacing:-.03em;white-space:nowrap}"
    + "#lh-gate .g-brand img{width:22px;height:22px;object-fit:contain;border-radius:6px;flex:none}"
    + "#lh-gate .g-nav{margin-left:auto;display:flex;gap:2px}"
    + "#lh-gate .g-nav a{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:700;color:#475569;text-decoration:none;white-space:nowrap}"
    + "#lh-gate .g-nav a:hover{background:#f1f5f9;color:#0f172a}"
    + "#lh-gate .g-main{flex:1 0 auto;display:flex;align-items:center;justify-content:center;padding:28px 16px}"
    + "#lh-gate .card{width:min(420px,100%);background:var(--lds-surface-1,#fff);border-radius:20px;padding:38px 34px 26px;box-shadow:0 30px 70px -40px rgba(15,23,42,.4)}"
    + "#lh-gate .eyebrow{font-size:13px;font-weight:700;color:var(--lds-accent,#1d4ed8)}"
    + "#lh-gate h1{font-size:26px;line-height:1.35;letter-spacing:-.045em;margin:12px 0 22px;font-weight:800}"
    + "#lh-gate button{width:100%;height:40px;min-height:0;border-radius:999px;border:0;background:var(--text-primary,#0f172a);color:var(--lds-canvas-1,#fff);font:inherit;font-weight:700;font-size:15px;cursor:pointer}"
    + "#lh-gate button:disabled{opacity:.5;cursor:default}"
    + "#lh-gate .g-more{display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;margin-top:6px;border-radius:999px;font-size:13.5px;font-weight:700;color:#1d4ed8;text-decoration:none}"
    + "#lh-gate .g-more:hover{background:#eef3ff}"
    + "#lh-gate .msg{min-height:20px;margin-top:10px;font-size:13px;color:var(--negative,#b42318);font-weight:600}"
    + "#lh-gate .note{font-size:12.5px;color:var(--text-muted,#64748b);line-height:1.65;margin-top:8px;padding-top:16px;border-top:1px solid var(--border-subtle,#e2e8f0)}"
    + "#lh-gate .g-foot{flex:none;background:#fff;border-top:1px solid #e2e8f0;padding:14px 24px max(18px,env(safe-area-inset-bottom))}"
    + "#lh-gate .g-foot .fam{display:flex;flex-wrap:wrap;gap:2px 4px;margin-bottom:6px}"
    + "#lh-gate .g-foot .fam a{display:inline-flex;align-items:center;min-height:44px;padding:0 11px;border-radius:999px;font-size:13px;font-weight:700;color:#334155;text-decoration:none;white-space:nowrap}"
    + "#lh-gate .g-foot .fam a:hover{background:#f1f5f9;color:#0f172a}"
    + "#lh-gate .g-foot p{margin:0;font-size:12.5px;line-height:1.6;color:#64748b}"
    + "@media(max-width:480px){#lh-gate .g-head{padding:8px 14px}#lh-gate .g-nav a{padding:0 9px;font-size:12.5px}#lh-gate .card{padding:28px 22px 20px}#lh-gate h1{font-size:23px}#lh-gate .g-foot{padding:10px 14px max(14px,env(safe-area-inset-bottom))}}";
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
    var FAMILY = [
      ["렛츠뉴스", "news"], ["렛츠에셋", "asset"], ["렛츠아트", "art"], ["렛츠뮤직", "music"],
      ["렛츠피플", "people"], ["렛츠카트", "cart"], ["렛츠캠핑", "camp"], ["렛츠뷰", "cctv"],
      ["렛츠인슈", "insu"], ["렛츠로", "law"], ["컬처플로우", "culture"], ["렛츠헤어", "hair"]
    ];
    var ORIGIN = "https://pyw31337.github.io/";
    gate.innerHTML = '<header class="g-head">'
      + '<a class="g-brand" href="' + ORIGIN + 'lets/"><img src="' + ORIGIN + 'lets/favicon-64.png" alt="" width="22" height="22" decoding="async"><span>Let\'s Hub</span></a>'
      + '<nav class="g-nav" aria-label="공개 메뉴"><a href="' + ORIGIN + 'lets/machines.html">기기 작업</a><a href="' + ORIGIN + 'lets/me.html">마이페이지</a></nav>'
      + '</header>'
      + '<div class="g-main"><section class="card" aria-labelledby="lhTitle"><p class="eyebrow">Let\'s 마스터 허브</p>'
      + '<h1 id="lhTitle">관리자만 들어갈 수 있어요</h1>'
      + '<button type="button" id="lhBtn">Google 계정으로 로그인</button>'
      + '<a class="g-more" href="' + ORIGIN + 'lets/machines.html">로그인 없이 기기 작업 보기 →</a>'
      + '<p class="msg" id="lhMsg" role="alert" aria-live="polite"></p>'
      + '<p class="note">렛츠허브는 렛츠 서비스들의 운영·수집 상태를 지켜보는 관제 화면이에요. 화면 잠금만 걸려 있고, 허브가 읽는 운영 데이터 파일은 공개 주소 그대로이며 실행·중지에는 제어 키가 따로 필요해요.</p></section></div>'
      + '<footer class="g-foot"><nav class="fam" aria-label="렛츠 서비스">'
      + FAMILY.map(function (f) { return '<a href="' + ORIGIN + f[1] + '/">' + f[0] + '</a>'; }).join("")
      + '</nav><p>렛츠허브 · 렛츠 서비스 <span aria-hidden="true">·</span> 운영은 사람이, 관제는 시스템이.</p></footer>';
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
