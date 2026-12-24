#!/usr/bin/env python3
"""공통 규칙 가드 매니페스트와 검사기 구현이 어긋나지 않는지 검증한다.

config/lds_common_rules.json의 guard 선언(block/legacy/warn)이
sdk/check-design.mjs의 RULE_SEVERITY와 정확히 일치하고, 선언된 규칙마다
검사 구현(심각도 표 밖의 사용처)이 있는지 확인한다. 규칙을 문서/설정에만
적어 두고 검사기가 모르는 상태(전파 빈틈)를 CI에서 잡기 위한 장치다.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HARD_RULES = {"hub-link", "letsview-login"}


def main() -> int:
    contract = json.loads((ROOT / "config/lds_common_rules.json").read_text(encoding="utf-8"))
    guard = contract.get("guard")
    if not isinstance(guard, dict):
        print("guard manifest missing in config/lds_common_rules.json", file=sys.stderr)
        return 1
    checker_path = ROOT / guard.get("checker", "")
    if not checker_path.is_file():
        print(f"guard checker not found: {guard.get('checker')}", file=sys.stderr)
        return 1
    source = checker_path.read_text(encoding="utf-8")
    match = re.search(r"RULE_SEVERITY\s*=\s*\{([^}]*)\}", source)
    if not match:
        print("RULE_SEVERITY not found in checker", file=sys.stderr)
        return 1
    implemented = dict(re.findall(r"'([a-z-]+)':\s*'(block|legacy|warn)'", match.group(1)))
    declared = {}
    errors = []
    for severity in ("block", "legacy", "warn"):
        rules = guard.get(severity)
        if not isinstance(rules, list) or not rules:
            errors.append(f"guard.{severity} must be a non-empty list")
            continue
        for rule in rules:
            if rule in declared:
                errors.append(f"{rule}: declared twice")
            declared[rule] = severity
    if declared != implemented:
        errors.append(f"manifest/checker severity mismatch: manifest={declared} checker={implemented}")
    missing_hard = HARD_RULES - {r for r, s in declared.items() if s == "block"}
    if missing_hard:
        errors.append(f"hard rules must be block: {sorted(missing_hard)}")
    for rule in declared:
        # 심각도 표 1회 + 실제 검사 사용처 1회 이상이어야 구현된 규칙이다.
        if source.count(f"'{rule}'") < 2:
            errors.append(f"{rule}: declared but not implemented in checker")
    if "--strict-common" not in source:
        errors.append("checker must support --strict-common promotion")
    if errors:
        print("Guard manifest violations:", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    print(f"Guard manifest passed: {len(declared)} rules "
          f"(block={len(guard['block'])}, legacy={len(guard['legacy'])}, warn={len(guard['warn'])}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
