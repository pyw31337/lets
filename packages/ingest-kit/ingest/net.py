"""공시 사이트용 HTTP 열기. 오래된 보험사 서버가 많아 아래 두 가지를 흡수한다. 인증서 검증은 끄지 않는다.
- URL 에 한글 등 비ASCII 가 있으면 퍼센트 인코딩(UnicodeEncodeError 방지)
- TLS 핸드셰이크 오류(구형 서버)는 보안 수준을 한 단계(SECLEVEL=1) 낮춘 컨텍스트로 한 번 더 시도
- HTTP 400 은 Referer·Accept 를 붙여 한 번 더 시도"""
import ssl, urllib.error, urllib.parse, urllib.request

def quote_url(url):
    p = urllib.parse.urlsplit(url)
    return urllib.parse.urlunsplit((p.scheme, p.netloc.encode("idna").decode("ascii") if not p.netloc.isascii() else p.netloc,
                                    urllib.parse.quote(p.path, safe="/%:@!$&'()*+,;=~-._"),
                                    urllib.parse.quote(p.query, safe="=&%:/?@!$'()*+,;~-._"), ""))

def _legacy_ctx():
    c = ssl.create_default_context()   # 인증서·호스트명 검증은 그대로 켜 둔다
    try: c.set_ciphers("DEFAULT:@SECLEVEL=1")
    except ssl.SSLError: pass
    return c

def _is_tls_error(e):
    r = getattr(e, "reason", e)
    return isinstance(r, ssl.SSLError) and not isinstance(r, ssl.SSLCertVerificationError) or "SSL" in str(r) and "CERTIFICATE_VERIFY" not in str(r)

def open_url(url, headers, timeout=60, opener=urllib.request.urlopen):
    """응답 객체를 돌려준다(with 로 사용). opener 는 시험용으로 바꿀 수 있다."""
    url = quote_url(url)
    hdr = dict(headers)
    def go(h, context=None):
        req = urllib.request.Request(url, headers=h)
        return opener(req, timeout=timeout, context=context) if context else opener(req, timeout=timeout)
    try:
        return go(hdr)
    except urllib.error.HTTPError as e:
        if e.code != 400: raise
        origin = "{0.scheme}://{0.netloc}/".format(urllib.parse.urlsplit(url))
        return go({**hdr, "Referer": origin, "Accept": "text/html,application/xhtml+xml,application/pdf,*/*;q=0.8", "Accept-Language": "ko-KR,ko;q=0.9"})
    except (urllib.error.URLError, ssl.SSLError, ConnectionError) as e:
        if isinstance(e, urllib.error.HTTPError) or not _is_tls_error(e): raise
        return go(hdr, _legacy_ctx())
