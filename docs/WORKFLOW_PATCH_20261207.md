# 워크플로 패치 — 2026-12-07

`.github/workflows/*.yml`은 GitHub 앱 토큰에 `workflows` 권한이 없으면 `git push`가 거부됩니다. 이번 커밋에서 워크플로를 직접 수정하지 못했다면 아래 두 파일을 그대로 반영해 주세요. 스크립트(`scripts/*.py`)는 이미 수정되어 있어 워크플로가 호출만 하면 됩니다.

## 0. 현재 상태 (2026-12-07)

- `data/hub/hub_view.json`은 `live-ops.yml`의 기존 `git add ... data/hub/` 경로에 포함되어 **워크플로 수정 없이도** 매 30분 집계에 커밋됩니다.
- 따라서 아래 패치 중 필요한 것은 **master_ecosystem_pulse.json의 일별 커밋**입니다. 이 파일이 커밋되지 않아 생태계 원장 증거가 12-03에 멈춰 있습니다.

## 1. `.github/workflows/daily_ingest.yml`

`Run Master Ecosystem Aggregator` 단계 마지막에 `build_hub_view.py`를 추가하고, 커밋 목록에 `master_ecosystem_pulse.json`·`collection_pulse.json`·`hub_view.json`을 넣습니다.

```diff
       - name: Run Master Ecosystem Aggregator & Sentinel Anomaly Guard
         run: |
           python scripts/enforce_retention_ttl.py
           python scripts/daily_ecosystem_aggregator.py
           python scripts/sentinel_anomaly_guard.py
           python scripts/build_cross_validation_hub.py
           python scripts/audit_free_tier_runway.py
           python scripts/collect_service_evidence.py
+          python scripts/build_hub_view.py
 
       - name: Commit and push changes
         run: |
           git config --local user.email "action@github.com"
           git config --local user.name "GitHub Action Bot"
-          git add -- data/cross_validation_hub.json data/free_tier_safety.json data/service_evidence.json
+          git add -- data/cross_validation_hub.json data/free_tier_safety.json data/service_evidence.json \
+            data/master_ecosystem_pulse.json data/collection_pulse.json data/hub_view.json
```

> `daily_ecosystem_aggregator.py`도 실행 끝에 `build_hub_view.py`를 호출하지만, 명시적으로 한 번 더 두면 집계 스크립트가 바뀌어도 화면 뷰가 빠지지 않습니다.

## 2. `.github/workflows/live-ops.yml`

`Publish changed snapshot` 단계의 `git add`에 `data/hub_view.json`을 추가합니다. (`aggregate_collection_pulse.py`가 같은 회차에 `hub_view.json`을 생성합니다.)

```diff
       - name: Publish changed snapshot
         run: |
           git config user.name "LetsHub Operations Bot"
           git config user.email "action@github.com"
-          git add data/live_operations.json data/collection_pulse.json data/automation_runs.json data/observability/source_validation.json data/observability/self_audit.json data/observability/action_plan.json data/observability/snapshot_history.json data/observability/remediation_history.json data/hub/
+          git add data/live_operations.json data/collection_pulse.json data/automation_runs.json data/observability/source_validation.json data/observability/self_audit.json data/observability/action_plan.json data/observability/snapshot_history.json data/observability/remediation_history.json data/hub/ data/hub_view.json
```

## 3. 적용 확인

```bash
gh workflow run daily_ingest.yml -R pyw31337/lets
gh run watch -R pyw31337/lets
git pull
python3 -c "import json;d=json.load(open('data/hub_view.json'));print(d['summary'])"
```

`data/hub_view.json`의 `generated_at`이 방금 시각이고, `summary.last_aggregate_age_minutes`가 65 이하이면 정상입니다.

## 4. 왜 필요한가

- 기존 `daily_ingest.yml`은 `master_ecosystem_pulse.json`을 **커밋하지 않아** 2026-12-03 이후 값이 0으로 고정됐고, 허브가 이를 "정상"으로 덮어썼습니다.
- `live-ops.yml`은 `hub_view.json`을 커밋하지 않아 화면이 마지막 집계 이후 갱신되지 않습니다.
- 두 파일 모두 `contents: write` 권한은 있으므로, 경로를 추가하는 것만으로 매 회차 최신 뷰가 배포됩니다.
