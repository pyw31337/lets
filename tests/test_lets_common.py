"""전 서비스 공통 규칙 §29 검수 (docs/DESIGN_SYSTEM.md §29).

가로스크롤 제거 · vertical-middle · 텍스트 박스 이탈 금지 · 마이페이지
우측 끝 · 실행취소 토스트 · 차트 툴팁 · 커스텀 컨트롤 · 둥근 박스가
공통 SDK(css/lets-design-system.css, sdk/lds-common.css, js)에 있는지 센다.
"""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


CSS_FILES = ("css/lets-design-system.css", "sdk/lds-common.css")

# 규칙마다 공통 CSS에 반드시 있어야 하는 표지
MARKERS = {
    "가로스크롤 제거": "overflow-x: clip",
    "vertical-middle": "vertical-align: middle",
    "텍스트 박스 이탈 금지": "overflow-wrap: break-word",
    "긴 텍스트 이탈 금지": "overflow-wrap: anywhere",
    "모든 글자 이탈 금지": "body { overflow-wrap: break-word; }",
    "마이페이지 우측 끝": "margin-left: auto",
    "실행취소 토스트": "toast--undo",
    "차트 툴팁": "lds-chart-tooltip",
    "커스텀 컨트롤": "appearance: none",
    "둥근 박스": "border-radius: var(--lds-r",
}


class TestLetsCommon(unittest.TestCase):
    def test_common_css_has_all_rules(self):
        for rel in CSS_FILES:
            css = read(rel)
            self.assertIn("§29", css, rel)
            for rule, marker in MARKERS.items():
                # sdk 공통 CSS는 --lds-r-box, 메인 CSS는 --lds-radius-box
                if rule == "둥근 박스" and "lets-design-system" in rel:
                    marker = "border-radius: var(--lds-radius-box"
                self.assertIn(marker, css, f"{rel}: {rule} ({marker})")

    def test_mypage_slot_pushed_right(self):
        for rel in CSS_FILES:
            css = read(rel)
            self.assertIn(".lauth-slot", css, rel)
            self.assertIn("order: 999", css, rel)

    def test_chart_tooltip_and_undo_js(self):
        js = read("js/lets-design-system.js")
        self.assertIn("LdsChartTooltip", js)
        self.assertIn("clamp", js)
        self.assertIn("LdsUndoToast", js)
        # 실행취소 원본은 인증 SDK
        self.assertIn("undoToast", read("sdk/lets-auth.js"))

    def test_common_rules_load_for_sdk_consumers(self):
        auth = read("sdk/lets-auth.js")
        base = read("sdk/lds-base.css")
        self.assertIn("sdk/lds-common.css", auth)
        self.assertIn("lets-design-system.js", auth)
        self.assertIn('@import url("./lds-common.css")', base)

    def test_docs_section_29(self):
        doc = read("docs/DESIGN_SYSTEM.md")
        self.assertIn("## 29. 전 서비스 공통 규칙", doc)
        for rule in ("가로스크롤", "vertical-middle", "박스 이탈",
                     "마이페이지 우측 끝", "실행취소 토스트", "차트 툴팁",
                     "커스텀 컨트롤", "둥근 박스"):
            self.assertIn(rule, doc, rule)


if __name__ == "__main__":
    unittest.main()
