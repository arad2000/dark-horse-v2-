"""Contract tests for TECH-01b discover completeness and scoring stability."""
from contextlib import ExitStack
import asyncio
import copy
import importlib.util
import json
import logging
import sys
import types
import unittest
from unittest.mock import patch

from fastapi import APIRouter


def _module_exists(name):
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ModuleNotFoundError, ValueError):
        return False


def _stub_module(name, **attributes):
    module = types.ModuleType(name)
    for key, value in attributes.items():
        setattr(module, key, value)
    sys.modules[name] = module


# This checkout intentionally omits unrelated API routers; stub them so these
# tests can import and exercise the discover route without importing those APIs.
for _name, _attributes in (
    ("admin_router", {"router": APIRouter()}),
    ("commercial_api", {"router": APIRouter()}),
    ("feedback_api", {"router": APIRouter(), "legacy_router": APIRouter()}),
):
    if _name not in sys.modules and not _module_exists(_name):
        _stub_module(_name, **_attributes)

# Counseling is unrelated to discover; avoid making the route tests depend on
# its optional HTTP client when it is not installed in a minimal test env.
if "ai_counsel_service" not in sys.modules and not _module_exists("httpx"):
    _stub_module("ai_counsel_service", generate_counseling=lambda *args, **kwargs: None)

import main_v2
from dark_horse_engine_v2 import DarkHorseEngineV2


async def _asgi_post_json(app, path, payload):
    body = json.dumps(payload).encode("utf-8")
    sent = []
    received = False

    async def receive():
        nonlocal received
        if received:
            return {"type": "http.disconnect"}
        received = True
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(message):
        sent.append(message)

    raw_path = path.encode("ascii")
    await app(
        {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.3"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": path,
            "raw_path": raw_path,
            "query_string": b"",
            "root_path": "",
            "headers": [
                (b"host", b"testserver"),
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode("ascii")),
            ],
            "client": ("testclient", 12345),
            "server": ("testserver", 80),
        },
        receive,
        send,
    )
    start = next(message for message in sent if message["type"] == "http.response.start")
    response_body = b"".join(
        message.get("body", b"") for message in sent if message["type"] == "http.response.body"
    )
    return start["status"], json.loads(response_body or b"{}")


class DiscoveryCompletenessContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        disabled_level = logging.root.manager.disable
        logging.disable(logging.CRITICAL)
        try:
            cls.engine = DarkHorseEngineV2(motives_path="docs/data/micro_motives.json")
        finally:
            logging.disable(disabled_level)

    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.object(main_v2.app.state, "engine", self.engine, create=True))
        self.stack.enter_context(patch("main_v2._authenticated_user_id", return_value=None))
        self.stack.enter_context(
            patch("main_v2._persist_discovery_session", return_value=("tech-test-session", 8))
        )
        self.persist = self.stack.enter_context(
            patch("main_v2._persist_major_results", return_value=True)
        )
        self.payload = {
            "micro_motives": [
                "MED-001", "MED-002", "DENT-001", "DENT-002", "PHAR-001", "PHAR-002"
            ],
            "sjt_answers": {f"sjt_{i}": "A" for i in range(1, 26)},
            "conjoint_choices": {f"conj_{i}": f"Q{i}A" for i in range(1, 16)},
        }

    def post(self, payload=None):
        return asyncio.run(
            _asgi_post_json(
                main_v2.app,
                "/api/v2/darkhorse/discover",
                self.payload if payload is None else payload,
            )
        )

    def assert_contract_fields(self, result):
        self.assertIn("assessment_status", result)
        self.assertIn("failed_major_count", result)
        self.assertIs(type(result["failed_major_count"]), int)
        self.assertIn("input_issues", result)
        self.assertIsInstance(result["input_issues"], list)

    def test_valid_input_with_matches_is_http_200_and_keeps_scores_and_order(self):
        status, body = self.post()
        self.assertEqual(status, 200)
        result = body["discovery_result"]
        self.assert_contract_fields(result)
        self.assertEqual(result["assessment_status"], "ok_with_matches")
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["failed_major_count"], 0)
        self.assertEqual(result["input_issues"], [])
        # Captured on the requested pre-change HEAD (2876b2a); the status work
        # must not alter the established scoring formula or ranking.
        self.assertEqual(
            [(row["major_id"], row["fit_score"]) for row in result["recommendations"]],
            [(2, 44.1), (1, 43.1), (3, 41.0)],
        )
        self.persist.assert_called_once()
        self.assertEqual(self.persist.call_args.args[1], result["recommendations"])

    def test_valid_input_without_matches_is_http_200_and_persists_empty_result(self):
        payload = copy.deepcopy(self.payload)
        payload["micro_motives"] = ["MED-001"]
        status, body = self.post(payload)
        result = body["discovery_result"]
        self.assertEqual(status, 200)
        self.assert_contract_fields(result)
        self.assertEqual(result["assessment_status"], "ok_no_matches")
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["recommendations"], [])
        self.assertEqual(result["total_matches"], 0)
        self.persist.assert_called_once_with(8, [])

    def test_legacy_incomplete_engine_result_is_not_reported_as_no_matches(self):
        incomplete = {
            "assessment_status": "incomplete",
            "failed_major_count": 0,
            "input_issues": [],
            "discovered_majors": [],
            "method": {},
            "summary": {},
        }
        with patch.object(self.engine, "discover_individuality", return_value=incomplete):
            status, body = self.post()
        result = body["discovery_result"]
        self.assertEqual(status, 500)
        self.assert_contract_fields(result)
        self.assertEqual(result["assessment_status"], "partial_engine_failure")
        self.assertNotEqual(result["assessment_status"], "ok_no_matches")
        self.persist.assert_not_called()

    def test_incomplete_or_invalid_s_and_v_are_422_and_never_persisted(self):
        cases = (
            ("sjt_answers", lambda data: data["sjt_answers"].pop("sjt_25")),
            ("sjt_answers", lambda data: data["sjt_answers"].update(sjt_1="F")),
            ("conjoint_choices", lambda data: data["conjoint_choices"].pop("conj_15")),
            ("conjoint_choices", lambda data: data["conjoint_choices"].update(conj_1="Q2A")),
        )
        for field, mutate in cases:
            with self.subTest(field=field, mutate=mutate):
                payload = copy.deepcopy(self.payload)
                mutate(payload)
                status, body = self.post(payload)
                result = body["discovery_result"]
                self.assertEqual(status, 422)
                self.assert_contract_fields(result)
                self.assertEqual(result["assessment_status"], "incomplete_input")
                self.assertEqual(result["status"], "incomplete")
                self.assertIn(field, result["input_issues"])
                self.assertEqual(result["recommendations"], [])
                self.persist.assert_not_called()

    def test_invalid_motives_are_incomplete_not_a_successful_empty_result(self):
        payload = copy.deepcopy(self.payload)
        payload["micro_motives"] = ["MED-001", "NOT-A-CODE"]
        status, body = self.post(payload)
        result = body["discovery_result"]
        self.assertEqual(status, 422)
        self.assert_contract_fields(result)
        self.assertEqual(result["assessment_status"], "incomplete_input")
        self.assertIn("micro_motives", result["input_issues"])
        self.assertNotEqual(result["assessment_status"], "ok_no_matches")
        self.persist.assert_not_called()

    def test_request_schema_validation_has_structured_discover_contract(self):
        payload = copy.deepcopy(self.payload)
        payload["sjt_answers"] = []
        status, body = self.post(payload)
        result = body["discovery_result"]
        self.assertEqual(status, 422)
        self.assert_contract_fields(result)
        self.assertEqual(result["assessment_status"], "incomplete_input")
        self.assertIn("sjt_answers", result["input_issues"])
        self.persist.assert_not_called()

    def test_one_major_exception_is_counted_as_partial_failure_and_never_persisted(self):
        original = self.engine._compute_m_score

        def fail_one_major(motives, major):
            if major.get("id") == 2:
                raise RuntimeError("private_fixture.py")
            return original(motives, major)

        with patch.object(self.engine, "_compute_m_score", side_effect=fail_one_major):
            with self.assertLogs("darkhorse_engine_final", level="ERROR"):
                status, body = self.post()

        result = body["discovery_result"]
        self.assertEqual(status, 500)
        self.assert_contract_fields(result)
        self.assertEqual(result["assessment_status"], "partial_engine_failure")
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["failed_major_count"], 1)
        self.assertGreater(result["total_matches"], 0)
        self.assertNotEqual(result["assessment_status"], "ok_no_matches")
        self.persist.assert_not_called()


if __name__ == "__main__":
    unittest.main(verbosity=2)
