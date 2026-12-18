import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
GUARD = ROOT / "sdk" / "check-design.mjs"


class TestDesignGuard(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        (self.root / "index.html").write_text(
            '<link rel="stylesheet" href="sdk/lds-tokens.css">'
            '<style>.caption { font-size: 11px; }</style>',
            encoding="utf-8",
        )

    def tearDown(self):
        self.temp.cleanup()

    def run_guard(self, *args):
        return subprocess.run(
            ["node", str(GUARD), str(self.root), *args],
            check=False,
            capture_output=True,
            text=True,
        )

    def test_default_mode_fails_for_a_violation(self):
        result = self.run_guard()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("::error", result.stdout)

    def test_warn_mode_is_explicit_and_non_blocking(self):
        result = self.run_guard("--warn")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("::warning", result.stdout)

    def test_invalid_exclusion_config_fails_closed(self):
        (self.root / ".design-guard.json").write_text(
            '{"exclude":[{"path":"../outside","kind":"legacy","reason":"invalid"}]}',
            encoding="utf-8",
        )
        result = self.run_guard()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("exclude-config", result.stdout)

    def test_only_shared_sdk_base_constants_are_allowed(self):
        sdk = self.root / "sdk"
        sdk.mkdir()
        (sdk / "lds-tokens.css").write_text(":root {}", encoding="utf-8")
        (sdk / "lets-auth.js").write_text(
            "var B = 'https://pyw31337.github.io/lets/';",
            encoding="utf-8",
        )
        (sdk / "other.js").write_text(
            "location.href = 'https://pyw31337.github.io/lets/';",
            encoding="utf-8",
        )
        result = self.run_guard("--self")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("file=sdk/other.js", result.stdout)
        self.assertNotIn("file=sdk/lets-auth.js", result.stdout)


if __name__ == "__main__":
    unittest.main()
