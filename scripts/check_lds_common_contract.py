#!/usr/bin/env python3
"""Fail when the LDS §29 service adoption inventory is incomplete or invalid."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_EXCLUSIONS = {"metro", "yasu"}
STATUSES = {"sdk_autoload", "tracked_gap", "not_applicable"}


def validate(
    hub_registry: dict[str, Any],
    contract: dict[str, Any],
    lifecycle_registry: dict[str, Any],
) -> list[str]:
    errors: list[str] = []
    if contract.get("schema") != "lets_lds_common_contract_v1":
        errors.append("unsupported or missing contract schema")
    if contract.get("source_registry") != "config/hub_registry.json":
        errors.append("source_registry must point to config/hub_registry.json")
    if contract.get("supplemental_registry") != "data/service_lifecycle.json":
        errors.append("supplemental_registry must point to data/service_lifecycle.json")
    if contract.get("rules") != "docs/DESIGN_SYSTEM.md#29":
        errors.append("rules must point to docs/DESIGN_SYSTEM.md#29")
    if contract.get("lds_version") != "v5.10.0":
        errors.append("lds_version must be v5.10.0")
    if contract.get("microinteraction_rules") != "docs/DESIGN_SYSTEM.md#32":
        errors.append("microinteraction_rules must point to docs/DESIGN_SYSTEM.md#32")

    excluded = contract.get("excluded_services")
    if not isinstance(excluded, dict) or set(excluded) != EXPECTED_EXCLUSIONS:
        errors.append("excluded_services must contain exactly metro and yasu")
        excluded = excluded if isinstance(excluded, dict) else {}
    for service_id in EXPECTED_EXCLUSIONS:
        if not isinstance(excluded.get(service_id), str) or not excluded[service_id].strip():
            errors.append(f"{service_id}: exclusion reason is required")

    registry_services = {
        item.get("id"): item
        for item in hub_registry.get("services", [])
        if isinstance(item, dict) and isinstance(item.get("id"), str)
    }
    for service_id, service in (lifecycle_registry.get("services") or {}).items():
        if service_id in registry_services:
            if service.get("repository") != registry_services[service_id].get("repo"):
                errors.append(f"{service_id}: lifecycle repository does not match hub registry")
        else:
            registry_services[service_id] = {"repo": service.get("repository")}
    service_contracts = contract.get("services")
    if not isinstance(service_contracts, dict):
        return errors + ["services must be an object"]

    expected_ids = set(registry_services) - EXPECTED_EXCLUSIONS
    actual_ids = set(service_contracts)
    for service_id in sorted(expected_ids - actual_ids):
        errors.append(f"{service_id}: missing LDS adoption record")
    for service_id in sorted(actual_ids - expected_ids):
        errors.append(f"{service_id}: unexpected LDS adoption record")

    for service_id in sorted(expected_ids & actual_ids):
        record = service_contracts[service_id]
        if not isinstance(record, dict):
            errors.append(f"{service_id}: record must be an object")
            continue
        if record.get("repository") != registry_services[service_id].get("repo"):
            errors.append(f"{service_id}: repository does not match hub registry")
        status = record.get("status")
        if status not in STATUSES:
            errors.append(f"{service_id}: invalid status {status!r}")
            continue
        if status == "sdk_autoload":
            if record.get("entrypoint") != "sdk/lets-auth.js":
                errors.append(f"{service_id}: sdk_autoload requires sdk/lets-auth.js")
            if not isinstance(record.get("observed"), str) or not record["observed"].strip():
                errors.append(f"{service_id}: sdk_autoload evidence is required")
        elif status == "tracked_gap":
            for field in ("observed", "reason", "next_action"):
                if not isinstance(record.get(field), str) or not record[field].strip():
                    errors.append(f"{service_id}: tracked_gap requires {field}")
        elif status == "not_applicable":
            if not isinstance(record.get("reason"), str) or not record["reason"].strip():
                errors.append(f"{service_id}: not_applicable requires a reason")

    assets = contract.get("shared_sdk_assets")
    if assets != ["sdk/lds-common.css", "js/lets-design-system.js"]:
        errors.append("shared_sdk_assets must list the §29 stylesheet and interaction SDK")
    micro_assets = contract.get("microinteraction_sdk_assets")
    if micro_assets != ["sdk/lds-common.css", "sdk/lds-motion.js"]:
        errors.append("microinteraction_sdk_assets must list the §32 stylesheet and motion SDK")
    auth_source = (ROOT / "sdk/lets-auth.js").read_text(encoding="utf-8")
    if "sdk/lds-common.css" not in auth_source or "lets-design-system.js" not in auth_source:
        errors.append("lets-auth.js must load both shared §29 assets")
    if "sdk/lds-motion.js" not in auth_source:
        errors.append("lets-auth.js must load the §32 motion SDK")
    motion_path = ROOT / "sdk/lds-motion.js"
    if not motion_path.is_file() or "LDSMotion" not in motion_path.read_text(encoding="utf-8"):
        errors.append("sdk/lds-motion.js must exist and expose LDSMotion")
    base_source = (ROOT / "sdk/lds-base.css").read_text(encoding="utf-8")
    if 'url("./lds-common.css")' not in base_source:
        errors.append("lds-base.css must import lds-common.css")
    return errors


def main() -> int:
    try:
        hub = json.loads((ROOT / "config/hub_registry.json").read_text(encoding="utf-8"))
        contract = json.loads((ROOT / "config/lds_common_rules.json").read_text(encoding="utf-8"))
        lifecycle = json.loads((ROOT / "data/service_lifecycle.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"LDS common contract: unable to load registry: {exc}", file=sys.stderr)
        return 1

    errors = validate(hub, contract, lifecycle)
    if errors:
        print("LDS common contract violations:", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    print(
        f"LDS common contract passed: {len(contract['services'])} services tracked; "
        f"{len(EXPECTED_EXCLUSIONS)} excluded."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
