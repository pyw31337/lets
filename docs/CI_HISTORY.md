# CI 실행 이력 원장 (렛츠허브)

모든 서비스 저장소의 GitHub Actions 실행 결과를 한곳에 쌓고, 치명 장애만 알립니다.

- 수집: `scripts/ci_history/ledger.py` (`.github/workflows/ci-history.yml`, 매시 22·52분)
- 원장: `data/ci_history/runs.jsonl` (실행ID·시도회차로 중복 제거, 90일 보관)
- 요약: `data/ci_history/summary.json` → `monitor.html` "CI 실행 이력"
- 알림 상태: `data/ci_history/alerts.json` (같은 장애는 1회만 알림, 복구되면 해제)
- 비공개 저장소(limery)는 워크플로명·SHA·링크 없이 결과·시각만 기록

## 치명 기준
같은 워크플로가 **3회 연속** 실패하고 **6시간 넘게** 복구되지 않을 때 (schedule/push/수동 실행만). 연속 2회는 주의, 단발·PR·취소는 기록만 합니다.

## 알림 채널 (Secrets, 코드에 값 없음)
Telegram(`TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`), Discord/Slack 웹훅, 메일(`ALERT_SMTP_HOST/USER/PASS/MAIL_TO`, SSL 465). 설정된 채널로만 보냅니다.

## GitHub 기본 메일 끄기
`Run failed` 메일은 계정 설정이라 코드로 못 끕니다: https://github.com/settings/notifications → Actions → Email 해제.

## 자동 복구 (self-heal, 메일 없이 허브에서 종합 관제)
- 주의·치명 장애: 실패한 작업만 자동 재실행 (같은 장애 최대 2회, 3시간 간격). 품질/배포 계열 워크플로는 제외.
- 재실행으로 안 풀린 치명 장애: lets 저장소에 `[CI 치명] …` 이슈 1건으로 승격 (코드·설정 수정 필요).
- 복구되면 이슈 자동 종료. 모든 조치는 `data/ci_history/heal_log.jsonl` 에 남음.
- 토큰: `LETS_REMEDIATION_TOKEN`(타 저장소 재실행 권한). 없으면 읽기·기록만 하고 조치는 건너뜀.
- 한계: 자동화가 하는 일은 재실행·승격·종료까지입니다. 코드 수정은 승격 이슈를 보고 에이전트/사람이 처리합니다.
