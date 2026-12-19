from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
JS = (ROOT / "sdk" / "lets-auth.js").read_text(encoding="utf-8")
CSS = (ROOT / "sdk" / "lets-auth.css").read_text(encoding="utf-8")


def test_undo_toast_contract():
    # 기본 10초, 공개 API와 별칭
    assert "const UNDO_TOAST_MS = 10000;" in JS
    assert "A.undoToast = undoToast;" in JS
    assert "A.toastUndo = undoToast;" in JS
    # 하단 단일 토스트 재사용, 남은 초와 진행 바
    assert "document.querySelector('.lauth-toast')" in JS
    assert "lauth-undo-count" in JS
    assert "lauth-undo-progress" in JS
    assert "role', 'progressbar'" in JS
    # hover·포커스 일시정지와 재개
    assert "addEventListener('mouseenter'" in JS
    assert "addEventListener('mouseleave'" in JS
    assert "addEventListener('focusin'" in JS
    assert "addEventListener('focusout'" in JS
    # 하단 고정, 진행 바와 일시정지 상태 스타일
    assert re.search(r"\.lauth-toast\s*\{[^}]*position:\s*fixed", CSS), ".lauth-toast position: fixed"
    assert "bottom: max(24px, env(safe-area-inset-bottom))" in CSS
    assert ".lauth-undo-progress" in CSS
    assert ".lauth-undo-toast.is-paused .lauth-undo-bar" in CSS
