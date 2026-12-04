"""문서 → 텍스트. 순서: ① 텍스트 PDF(pdftotext/pypdf) ② 글자가 거의 없으면 스캔본으로 보고 Apple Vision OCR(ko-KR, accurate) ③ 이미지는 바로 OCR.
OCR 은 맥(macOS)에서만 동작한다. 맥이 아니면 OCR 대상은 'needs_ocr' 로 표시해 두고 맥 워커가 이어받는다."""
import os, platform, shutil, subprocess, tempfile

MIN_CHARS_PER_PAGE = 40
HERE = os.path.dirname(os.path.abspath(__file__))
OCR_SRC = os.path.join(HERE, "..", "ocr", "ocr.swift")

def _clean(t):
    t = t.replace("\x0c", "\n").replace("\r", "\n")
    return "\n".join(l.rstrip() for l in t.split("\n")).strip()

def pdf_text(path):
    if shutil.which("pdftotext"):
        r = subprocess.run(["pdftotext", "-layout", "-enc", "UTF-8", path, "-"], capture_output=True, timeout=600)
        if r.returncode == 0:
            return _clean(r.stdout.decode("utf-8", "ignore")), "pdftotext"
    try:
        from pypdf import PdfReader
        return _clean("\n".join((p.extract_text() or "") for p in PdfReader(path).pages)), "pypdf"
    except Exception:
        return "", "none"

def page_count(path):
    try:
        from pypdf import PdfReader
        return max(1, len(PdfReader(path).pages))
    except Exception:
        return 1

def _ocr_binary():
    exe = os.path.join(tempfile.gettempdir(), "lets_ocr_bin")
    if not os.path.exists(exe) or os.path.getmtime(exe) < os.path.getmtime(OCR_SRC):
        subprocess.run(["swiftc", "-O", OCR_SRC, "-o", exe], check=True, timeout=600)
    return exe

def ocr(path):
    if platform.system() != "Darwin":
        raise RuntimeError("needs_ocr: Apple Vision OCR 은 맥에서만 가능")
    r = subprocess.run([_ocr_binary(), path], capture_output=True, timeout=3600)
    if r.returncode != 0:
        raise RuntimeError("ocr 실패: " + r.stderr.decode("utf-8", "ignore")[:200])
    return _clean(r.stdout.decode("utf-8", "ignore")), "apple-vision"

def extract(path):
    """returns (text, method)"""
    ext = os.path.splitext(path)[1].lower()
    if ext in (".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".heic"):
        return ocr(path)
    if ext == ".pdf":
        text, m = pdf_text(path)
        if len(text) >= MIN_CHARS_PER_PAGE * page_count(path):
            return text, m
        t2, m2 = ocr(path)
        return (t2, m2) if len(t2) > len(text) else (text, m)
    if ext in (".txt", ".html", ".htm", ".xml", ".json"):
        return _clean(open(path, "rb").read().decode("utf-8", "ignore")), "plain"
    raise RuntimeError(f"지원하지 않는 형식: {ext}")
