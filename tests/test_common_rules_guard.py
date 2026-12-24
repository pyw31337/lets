import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CHECKER = ROOT / "sdk" / "check-design.mjs"
HEAD = ('<link rel="stylesheet" href="lds-tokens.css">' '<script src="https://pyw31337.github.io/lets/sdk/lets-auth.js"></script>')
          '<script src="https://pyw31337.github.io/lets/sdk/lets-auth.js"></script>'


def page(body, title="서비스"):
    return f"<!doctype html><html><head><title>{title}</title>{HEAD}</head><body>{body}</body></html>"


class CommonRulesGuardTest(unittest.TestCase):
    def run_checker(self, files, *flags):
        with tempfile.TemporaryDirectory() as tmp:
            for name, content in files.items():
                path = Path(tmp) / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding="utf-8")
            return subprocess.run(
                ["node", str(CHECKER), tmp, *flags],
                capture_output=True, text=True, timeout=60,
            )

    def test_hub_link_blocks_even_in_warn_mode(self):
        result = self.run_checker(
            {"index.html": page('<a href="https://pyw31337.github.io/lets/">허브</a>')}, "--warn")
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn("hub-link", result.stdout)

    def test_letsview_login_blocks_even_in_warn_mode(self):
        result = self.run_checker({"index.html": page("", title="렛츠뷰")}, "--warn")
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn("letsview-login", result.stdout)

    def test_letsview_noaccount_passes(self):
        html = page("", title="렛츠뷰").replace("<html>", "<html data-lets-noaccount>")
        result = self.run_checker({"index.html": html}, "--warn")
        self.assertEqual(result.returncode, 0, result.stdout)

    def test_native_dialog_warns_then_blocks_when_promoted(self):
        files = {"index.html": page("<script>confirm('삭제할까요?')</script>")}
        warn = self.run_checker(files)
        self.assertEqual(warn.returncode, 0, warn.stdout)
        self.assertIn("native-dialog", warn.stdout)
        strict = self.run_checker(files, "--strict-common")
        self.assertEqual(strict.returncode, 1, strict.stdout)

    def test_entry_without_common_sdk_warns(self):
        html = "<!doctype html><html><head>" + HEAD + "</head><body></body></html>"
        # 토큰만 있고 공통 SDK가 없는 진입 화면은 전파 누락으로 드러나야 한다.
        html = html.replace("lets-auth.js", "other.js")
        result = self.run_checker({"index.html": html})
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("common-sdk-missing", result.stdout)

    def test_hscroll_and_capsule_warn(self):
        files = {
            "index.html": page(""),
            "style.css": ".row { overflow-x: auto; } .toast { border-radius: 999px; }",
        }
        result = self.run_checker(files)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("hscroll", result.stdout)
        self.assertIn("capsule-box", result.stdout)


if __name__ == "__main__":
    unittest.main()
