# 기기 작업 — 아이맥 · 맥미니 일별 집계

집 **아이맥**과 회사 **맥미니**가 하루에 어떤 작업을 몇 건 했는지 KST 기준으로 모아 보여 줍니다.
렛츠허브(`machines.html`, 허브 첫 화면의 「기기 작업」 섹션)와 각 서비스 관리 화면(공용 위젯)이
같은 파일 하나를 읽습니다.

## 어디에 있나

| 무엇 | 경로 |
|---|---|
| 집계 파일(화면이 읽는 유일한 원천) | `data/machines/daily.json` |
| 집계 스크립트 | `scripts/build_machine_daily.py` |
| 공용 위젯 | `js/lets-machine-widget.js` (+ `js/lets-daily-chart.js`, `js/lds-info.js`) |
| 전체 화면 | `machines.html` (`?service=insu`로 한 서비스만) |

## 원천

비공개 저장소 `pyw31337/macmini-workflow-handoff`의 `mac-worker/`입니다.

- `results/<host>/<job_id>.json` — 두 맥이 90초마다 큐를 확인해 실행한 작업의 결과.
  `status`(ok·failed·timeout·expired·rejected), `duration_s`, `finished_at`(+09:00), `note`(작업 설명)가 있습니다.
- `status/<host>.json` — 30분 주기 상태 보고. 모델·가동 시간·대기 큐·LaunchAgent·디스크.

작업이 어느 서비스 일인지는 `note`와 `job_id`의 낱말로 가릅니다(`RULES`). 맞는 낱말이 없으면
`운영·진단`(diag·launchd·메모리·저장소 동기화) 또는 `기타`로 둡니다.

## 계약 (`data/machines/daily.json`, schema `lets_machine_daily_v1`)

```jsonc
{
  "generated_at": "2026-12-11T07:51:42+09:00",   // 만든 시각(KST)
  "reference_date": "2026-12-11",               // '오늘'의 기준일
  "last_observed_at": "2026-12-11T07:44:57+09:00",
  "machines": {
    "imac": {
      "label": "집 아이맥", "model": "iMac21,1", "online": true,
      "queue": {"pending_for_host": 8, "pending_total": 54},
      "totals": {"jobs": 90, "ok": 81, "failed": 7, "other": 2, "duration_s": 3552.9, "since": "2026-12-07"},
      "series": {                                  // LDS §20 계약
        "jobs":    {"unit": "건", "points": [{"date": "2026-12-11", "count": 7, "delta": 7}]},
        "minutes": {"unit": "분", "points": [...]},
        "failed":  {"unit": "건", "points": [...]}
      },
      "days": [{ "date": "2026-12-11", "jobs": 7, "ok": 5, "failed": 1, "other": 1,
                 "duration_s": 379.7,
                 "services": [{"id": "cctv", "label": "렛츠뷰", "jobs": 4, "failed": 1, "items": [...]}],
                 "items": [{"id": "...", "time": "06:54", "service": "cctv", "note": "...",
                            "status": "ok", "duration_s": 17.6}] }]
    },
    "macmini": { ... }
  },
  "days": [{"date": "2026-12-11", "jobs": 17, "failed": 3, "machines": {"imac": {...}, "macmini": {...}}}],
  "services": {
    "insu": {"label": "렛츠인슈", "jobs": 60, "failed": 15,
             "machines": {"imac": {"jobs": 5, "days": [...], "recent": [...]}, "macmini": {...}},
             "series": {"imac": {"points": [...]}, "macmini": {...}}, "recent": [...]}
  },
  "summary": {"today": {...}, "yesterday": {...}, "week": {...}, "by_machine": {...},
              "by_service": {...}, "by_service_today": {...}}
}
```

- 날짜는 모두 KST입니다. `series.points`의 빈 날은 0(그날 실행 없음)입니다.
- `delta`는 **전일 대비 작업량 차이**입니다(막대). 누적값이 아니라 그날 건수라서, 차트 제목은
  `일별 작업`, 막대 이름은 `전일 대비`를 씁니다(`LetsDailyChart.chart(points, {barLabel:'전일 대비'})`).
- 원천 결과 파일이 나중에 정리되어도 스크립트가 기존 파일을 읽어 **사라진 날짜를 보존**합니다
  (`preserved: true`로 표시, 항목 목록은 비웁니다).

## 위젯 쓰는 법

```html
<div data-machines></div>             <!-- 두 기기 전체 -->
<div data-machines="insu"></div>      <!-- 그 서비스 작업만 -->
<script src="https://pyw31337.github.io/lets/js/lets-machine-widget.js" defer></script>
```

관리 화면처럼 붙일 자리가 없으면 `LetsMachineWidget.mountSection('insu')`를 부르면
본문 그리드(`.shell`) 아래에 한 줄로 붙습니다. 서비스 `admin/admin.js` 끝에는 이 한 줄이 들어 있습니다.

## 갱신

```bash
cd ~/Developer/lets
python3 scripts/build_machine_daily.py --repo ~/Developer/macmini-workflow-handoff
git add data/machines/daily.json && git commit -m "data(machines): 기기 작업 일별 집계" && git push
```

GitHub Actions 워크플로는 토큰 권한(`workflows` 403) 때문에 쓰지 않습니다. 갱신은 클라우드에서
`git pull` → 스크립트 → 커밋·푸시 순서로 하는 예약 실행이 맡습니다(예약 실행 `🖥️ 맥 워커 데일리 집계`).
