"""monitor.html 현황판 표시 계약 회귀 테스트.

컬처플로우 소스별 신선도·수집 경고와, 상태를 읽지 못한 서비스 표시가
현황판에서 빠지지 않도록 고정한다.
"""

from pathlib import Path

MONITOR = (Path(__file__).resolve().parents[1] / "monitor.html").read_text(encoding="utf-8")


def test_culture_source_freshness_panel_is_wired():
    assert 'id="culturePanel"' in MONITOR
    assert "scraper-health.json" in MONITOR
    assert "renderCulture();" in MONITOR
    assert "loadCulture()," in MONITOR


def test_culture_collection_warnings_are_shown():
    assert "source-freshness" in MONITOR
    assert "열린 수집 경고" in MONITOR
    assert "수집 경고 목록을 받지 못했어요" in MONITOR


def test_unreadable_services_are_not_dropped():
    # 집계에서 ok=false인 서비스, 직접 읽기 실패, 집계 기록 없음 모두 표시한다.
    assert "agg.ok === false" in MONITOR
    assert "direct.ok === false" in MONITOR
    assert "상태 집계에 기록 없음" in MONITOR
    assert "상태 확인 불가" in MONITOR
    assert '"unreadable"' in MONITOR
    # 허브 목록에 없어도 상태 수집 기록에 있으면 행을 만든다.
    assert "허브 목록 없음" in MONITOR
