"""LDS v5.10.0 §32 마이크로인터랙션 10원칙 계약 검수.

문서(DESIGN_SYSTEM §32) · 공용 CSS(sdk/lds-common.css) · JS(sdk/lds-motion.js) ·
자동 로더(sdk/lets-auth.js) · 마이페이지 게스트 가드(sdk/lets-mypage.js) ·
규칙 JSON(config/lds_common_rules.json) · 토큰(tokens/lets-design-tokens.json) ·
버전 표기(LDS v5.10.0)가 서로 어긋나지 않는지 센다.
"""
import json
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class TestLdsMotionContract(unittest.TestCase):
    def test_design_system_v59_and_section32(self):
        doc = read("docs/DESIGN_SYSTEM.md")
        self.assertIn("LDS v5.10.0 (정본)", doc)
        self.assertIn("## 32. 마이크로인터랙션 10원칙", doc)
        for item in (
            "하트 터뜨리기",
            "그 자리에서 펼치기",
            "뒤를 어둡게",
            "흔들어 알리기",
            "숫자 굴리기",
            "뼈대 먼저 보이기",
            "당기면 늘어나기",
            "버튼 안 로딩",
            "체크로 끝내기",
            "흐림에서 선명하게",
        ):
            self.assertIn(item, doc, item)
        self.assertIn("prefers-reduced-motion: reduce", doc)
        self.assertIn("LDSMotion", doc)

    def test_companion_docs_unify_version(self):
        for rel in ("docs/LETS_DESIGN_SYSTEM.md", "docs/LETS_DESIGN_SYSTEM_ADOPTION.md", "sdk/README.md"):
            text = read(rel)
            self.assertIn("v5.10.0", text, rel)
            self.assertIn("§32", text, rel)
        self.assertNotIn("LDS v3.5.0", read("docs/LETS_DESIGN_SYSTEM.md"))
        self.assertNotIn("v5.8.0", read("docs/DESIGN_SYSTEM.md"))

    def test_common_css_has_microinteraction_styles(self):
        css = read("sdk/lds-common.css")
        self.assertIn("§32", css)
        self.assertIn("§29", css)  # 기존 계약 유지
        for marker in (
            "@keyframes lds-shake",
            ".lds-shake",
            ".lds-heart-burst",
            ".lds-scrim",
            ".lds-skeleton",
            "lds-skeleton-shimmer",
            ".lds-roll",
            ".lds-pull",
            ".lds-btn-loading",
            ".lds-spinner",
            ".lds-btn-done",
            ".lds-img-blur",
            "img[data-lds-blur]",
            "prefers-reduced-motion: reduce",
        ):
            self.assertIn(marker, css, marker)

    def test_motion_sdk_exposes_all_api(self):
        js = read("sdk/lds-motion.js")
        for name in (
            "LDSMotion",
            "heartBurst",
            "expandInPlace",
            "flip",
            "scrim",
            "shake",
            "rollNumber",
            "skeleton",
            "bindPull",
            "setButtonLoading",
            "setButtonDone",
            "blurImages",
        ):
            self.assertIn(name, js, name)
        self.assertIn("data-lds-heart", js)
        self.assertIn("data-lds-roll", js)
        self.assertIn("data-lds-pull", js)
        self.assertIn("data-lds-blur", js)
        self.assertIn("prefers-reduced-motion: reduce", js)
        self.assertIn("invalid", js)

    def test_burst_shape_matches_button_icon(self):
        js = read("sdk/lds-motion.js")
        self.assertIn("data-lds-burst-shape", js)
        self.assertIn("STAR_D", js)
        self.assertIn(".lds-heart-burst--star", read("sdk/lds-common.css"))
        self.assertIn("--lds-star:", read("sdk/lds-tokens.css"))
        self.assertIn("터지는 모양은 버튼 아이콘과 같아야 한다", read("docs/DESIGN_SYSTEM.md"))

    def test_auth_loader_autoloads_motion_sdk_with_new_version(self):
        auth = read("sdk/lets-auth.js")
        self.assertIn("sdk/lds-common.css", auth)
        self.assertIn("sdk/lds-motion.js", auth)
        self.assertIn("20261220a", auth)
        # 버전 쿼리까지 맞을 때만 이미 실린 것으로 본다(캐시된 옛 공통 CSS 회피)
        self.assertIn("lds-common.css' + V", auth)

    def test_common_contract_records_microinteractions(self):
        contract = json.loads(read("config/lds_common_rules.json"))
        self.assertEqual(contract.get("lds_version"), "v5.10.0")
        self.assertEqual(contract.get("microinteraction_rules"), "docs/DESIGN_SYSTEM.md#32")
        self.assertEqual(
            contract.get("microinteraction_sdk_assets"),
            ["sdk/lds-common.css", "sdk/lds-motion.js"],
        )

    def test_tokens_record_microinteractions(self):
        tokens = json.loads(read("tokens/lets-design-tokens.json"))
        self.assertEqual(tokens.get("version"), "5.10.0")
        micro = tokens.get("microinteractions") or {}
        self.assertEqual(len(micro.get("items") or []), 10)
        self.assertIn("scrim", micro)
        self.assertIn("heart", micro)

    def test_pure_tokens_and_css_version(self):
        self.assertIn('--lds-version: "5.10.0"', read("sdk/lds-tokens.css"))
        self.assertIn('--lds-version: "5.10.0"', read("css/lets-design-system.css"))
        self.assertIn('--lds-ds-version: "5.10.0"', read("css/lds-hierarchy.css"))

    def test_mypage_asset_guest_does_not_call_me_api(self):
        js = read("sdk/lets-mypage.js")
        start = js.index("asset: async function")
        end = js.index("pick: async function")
        asset = js[start:end]
        self.assertIn("if (A.token)", asset)
        self.assertIn("A.api('/me/assets')", asset)
        guard = asset.index("if (A.token)")
        api_call = asset.index("A.api('/me/assets')")
        self.assertLess(guard, api_call, "A.api('/me/assets') must be inside the A.token guard")

    def test_motion_js_syntax(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not available")
        for rel in ("sdk/lds-motion.js", "sdk/lets-auth.js", "sdk/lets-mypage.js"):
            res = subprocess.run([node, "--check", str(ROOT / rel)], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, rel + "\n" + res.stderr)


if __name__ == "__main__":
    unittest.main()
