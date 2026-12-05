#!/bin/bash
# 로컬 큐·결과 → R2·D1 동기화(예산·한도 안에서). 환경변수는 ~/.lets_ingest.env(저장소 밖)에서 읽는다.
. "$HOME/.lets_ingest.env"
cd "$HOME/Developer/lets/packages/ingest-kit" || exit 1
exec "$HOME/lets_ingest_venv/bin/python" ingest.py sync
