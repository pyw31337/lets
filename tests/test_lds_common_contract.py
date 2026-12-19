import copy
import json
import pathlib
import unittest

from scripts.check_lds_common_contract import EXPECTED_EXCLUSIONS, validate

ROOT = pathlib.Path(__file__).resolve().parent.parent


def load_json(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


class TestLdsCommonContract(unittest.TestCase):
    def setUp(self):
        self.hub = load_json("config/hub_registry.json")
        self.contract = load_json("config/lds_common_rules.json")
        self.lifecycle = load_json("data/service_lifecycle.json")

    def test_every_registered_service_is_applied_or_tracked(self):
        self.assertEqual(validate(self.hub, self.contract, self.lifecycle), [])
        registry_ids = {service["id"] for service in self.hub["services"]}
        lifecycle_ids = set(self.lifecycle["services"])
        self.assertEqual(
            set(self.contract["services"]),
            (registry_ids | lifecycle_ids) - EXPECTED_EXCLUSIONS,
        )

    def test_missing_service_record_fails(self):
        contract = copy.deepcopy(self.contract)
        del contract["services"]["news"]
        self.assertIn(
            "news: missing LDS adoption record",
            validate(self.hub, contract, self.lifecycle),
        )

    def test_missing_lifecycle_only_service_record_fails(self):
        contract = copy.deepcopy(self.contract)
        del contract["services"]["source-lens"]
        self.assertIn(
            "source-lens: missing LDS adoption record",
            validate(self.hub, contract, self.lifecycle),
        )

    def test_tracked_gap_requires_reason_and_next_action(self):
        contract = copy.deepcopy(self.contract)
        record = contract["services"]["culture"]
        record.update(status="tracked_gap", observed="test", reason="test")
        record.pop("next_action", None)
        self.assertIn(
            "culture: tracked_gap requires next_action",
            validate(self.hub, contract, self.lifecycle),
        )

    def test_only_metro_and_yasu_are_excluded(self):
        contract = copy.deepcopy(self.contract)
        contract["excluded_services"]["people"] = "unexpected exclusion"
        self.assertTrue(
            any(
                "exactly metro and yasu" in error
                for error in validate(self.hub, contract, self.lifecycle)
            )
        )


if __name__ == "__main__":
    unittest.main()
