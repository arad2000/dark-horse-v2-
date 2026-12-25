"""BASE-GD-1: offline discover API golden snapshots for deploy HEAD c91a478d."""
from contextlib import ExitStack
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import main_v2


class DiscoverGoldenTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(main_v2.app.state, "engine", None, create=True))
        stack.enter_context(patch("main_v2._enforce_public_rate_limit"))
        stack.enter_context(patch("main_v2._require_charged_journey", return_value=7))
        stack.enter_context(
            patch("main_v2._persist_discovery_session", return_value=("base-gd", 8))
        )
        self.persist = stack.enter_context(
            patch("main_v2._persist_major_results", return_value=True)
        )
        self.client = TestClient(main_v2.app)
        self.addCleanup(self.client.close)
        self.payload = {
            "micro_motives": ["MED-001", "MED-002", "DENT-001", "DENT-002", "PHAR-001", "PHAR-002"],
            "sjt_answers": {f"sjt_{i}": "A" for i in range(1, 26)},
            "conjoint_choices": {f"conj_{i}": f"Q{i}A" for i in range(1, 16)},
        }

    def test_observed_deploy_behavior_c91a(self):
        """Run 15 offline API fixtures; assert behavior without changing product code."""
        def ranked(major_id, score):
            return {
                "major_id": major_id,
                "major_name_fa": f"fixture-{major_id}",
                "realm_fa": "fixture",
                "individuality_fit": {
                    "score": score,
                    "level": "medium",
                    "raw_components": {"m_score": 50.0, "v_score": 50.0},
                    "evidence": {},
                },
            }

        def unrankable(major_id):
            return {
                "major_id": major_id,
                "major_name_fa": f"fixture-{major_id}",
                "realm_fa": "fixture",
                "individuality_fit": {
                    "score": None,
                    "level": "insufficient",
                    "raw_components": {"m_score": 50.0, "v_score": None},
                    "evidence": {},
                },
            }

        def engine_result(
            status, *, failures=0, issues=(), rows=(), incomplete=(), s_assessment=None
        ):
            return {
                "assessment_status": status,
                "failed_major_count": failures,
                "input_issues": list(issues),
                "discovered_majors": list(rows),
                "incomplete_assessments": list(incomplete),
                "s_assessment": (
                    s_assessment if s_assessment is not None else {"status": "complete"}
                ),
                "method": {},
                "summary": {},
            }

        class StaticEngine:
            def __init__(self, result):
                self.result = result

            def discover_individuality(self, *_args):
                return self.result

        # Total 0/1/2 and persisted recommendation IDs are snapshots only.
        # Real M-input boundary/normalization remains covered by the existing
        # deploy-contract tests; these fixtures isolate API adapter behavior.
        cases = [
            {
                "name": "BASE-GD-01 ok_with_matches Total=2 sorted and persisted",
                "engine": engine_result("ok_with_matches", rows=[ranked(1, 43.2), ranked(2, 61.0)]),
                "http": 200, "assessment": "ok_with_matches", "ids": [2, 1],
                "persist_ids": [2, 1], "total": 2,
            },
            {
                "name": "BASE-GD-02 ok_no_matches Total=0 persists empty result",
                "engine": engine_result("ok_no_matches"),
                "http": 200, "assessment": "ok_no_matches", "ids": [],
                "persist_ids": [], "total": 0,
            },
            {
                "name": "BASE-GD-03 empty M is incomplete input",
                "engine": engine_result("incomplete_input", issues=["micro_motives"]),
                "request": {"micro_motives": []}, "http": 422,
                "assessment": "incomplete_input", "ids": [], "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-04 unknown M is incomplete input",
                "engine": engine_result("incomplete_input", issues=["micro_motives"]),
                "request": {"micro_motives": ["UNKNOWN-M"]}, "http": 422,
                "assessment": "incomplete_input", "ids": [], "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-05 mixed valid-invalid M is incomplete input",
                "engine": engine_result("incomplete_input", issues=["micro_motives"]),
                "request": {"micro_motives": ["MED-001", "UNKNOWN-M"]}, "http": 422,
                "assessment": "incomplete_input", "ids": [], "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-06 missing S is incomplete input",
                "engine": engine_result("incomplete_input", issues=["sjt_answers"]),
                "request": {"sjt_answers": {}}, "http": 422,
                "assessment": "incomplete_input", "ids": [], "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-07 incomplete S assessment without explicit issue",
                "engine": engine_result(
                    "ok_with_matches", s_assessment={"status": "incomplete_s_responses"}
                ),
                "http": 422, "assessment": "incomplete_input", "ids": [],
                "persist_ids": None, "total": 0, "issues": ["sjt_answers"],
            },
            {
                "name": "BASE-GD-08 incomplete V without rankable recommendation",
                "engine": engine_result("incomplete", rows=[unrankable(801)]),
                "http": 200, "assessment": "incomplete", "ids": [],
                "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-09 incomplete V keeps and persists healthy recommendation",
                "engine": engine_result(
                    "incomplete", rows=[ranked(901, 76.0), unrankable(902)]
                ),
                "http": 200, "assessment": "incomplete", "ids": [901],
                "persist_ids": [901], "total": 1,
            },
            {
                "name": "BASE-GD-10 partial failure with count and candidate never persists",
                "engine": engine_result(
                    "partial_engine_failure", failures=1, rows=[ranked(1001, 64.0)]
                ),
                "http": 500, "assessment": "partial_engine_failure", "ids": [1001],
                "persist_ids": None, "total": 1, "failed": 1,
            },
            {
                "name": "BASE-GD-11 explicit partial status with zero count remains 500",
                "engine": engine_result("partial_engine_failure"),
                "http": 500, "assessment": "partial_engine_failure", "ids": [],
                "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-12 negative failure count is contract failure",
                "engine": engine_result("ok_with_matches", failures=-1),
                "http": 500, "assessment": "partial_engine_failure", "ids": [],
                "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-13 boolean failure count is not an integer count",
                "engine": engine_result("ok_with_matches", failures=True),
                "http": 500, "assessment": "partial_engine_failure", "ids": [],
                "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-14 malformed S assessment is contract failure",
                "engine": engine_result("ok_with_matches", s_assessment="complete"),
                "http": 500, "assessment": "partial_engine_failure", "ids": [],
                "persist_ids": None, "total": 0,
            },
            {
                "name": "BASE-GD-15 legacy unknown status snapshots Total=1 without persist",
                "engine": engine_result("legacy_incomplete", rows=[ranked(1501, 43.2)]),
                "http": 500, "assessment": "partial_engine_failure", "ids": [1501],
                "persist_ids": None, "total": 1,
            },
        ]

        for case in cases:
            with self.subTest(case=case["name"]):
                self.persist.reset_mock()
                request_payload = dict(self.payload)
                request_payload.update(case.get("request", {}))
                with patch.object(main_v2.app.state, "engine", StaticEngine(case["engine"])):
                    with patch(
                        "main_v2.attach_strategy_value_alternatives",
                        side_effect=lambda _engine, majors, *_args: majors,
                    ):
                        response = self.client.post(
                            "/api/v2/darkhorse/discover", json=request_payload
                        )

                self.assertEqual(response.status_code, case["http"], response.text)
                body = response.json()
                result = body["discovery_result"]
                self.assertEqual(result["assessment_status"], case["assessment"])
                expected_status = (
                    "incomplete"
                    if case["assessment"] == "incomplete" or case["http"] != 200
                    else "complete"
                )
                self.assertEqual(result["status"], expected_status)
                self.assertEqual(result["total_matches"], case["total"])
                self.assertEqual(
                    [row["major_id"] for row in result["recommendations"]], case["ids"]
                )
                if "failed" in case:
                    self.assertEqual(result["failed_major_count"], case["failed"])
                if "issues" in case:
                    self.assertEqual(result["input_issues"], case["issues"])

                if case["persist_ids"] is None:
                    self.assertFalse(body["operational_result_persisted"])
                    self.persist.assert_not_called()
                else:
                    self.assertTrue(body["operational_result_persisted"])
                    self.persist.assert_called_once()
                    _session_id, stored = self.persist.call_args.args
                    self.assertEqual(
                        [row["major_id"] for row in stored], case["persist_ids"]
                    )
