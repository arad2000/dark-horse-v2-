"""TECH-01b: assessment status contract and scoring stability on deploy HEAD."""
from contextlib import ExitStack
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import main_v2
from dark_horse_engine_v2 import DarkHorseEngineV2


class DiscoveryCompletenessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = DarkHorseEngineV2(motives_path="docs/data/micro_motives.json")

    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(main_v2.app.state, "engine", self.engine, create=True))
        stack.enter_context(patch("main_v2._enforce_public_rate_limit"))
        stack.enter_context(patch("main_v2._require_charged_journey", return_value=7))
        stack.enter_context(patch("main_v2._persist_discovery_session", return_value=("tech-test", 8)))
        self.persist = stack.enter_context(patch("main_v2._persist_major_results", return_value=True))
        self.client = TestClient(main_v2.app)
        self.addCleanup(self.client.close)
        self.payload = {
            "micro_motives": ["MED-001", "MED-002", "DENT-001", "DENT-002", "PHAR-001", "PHAR-002"],
            "sjt_answers": {f"sjt_{i}": "A" for i in range(1, 26)},
            "conjoint_choices": {f"conj_{i}": f"Q{i}A" for i in range(1, 16)},
        }

    def check(self, http, status, failures=0):
        response = self.client.post("/api/v2/darkhorse/discover", json=self.payload)
        self.assertEqual(response.status_code, http, response.text)
        self.assertNotIn("private_fixture.py", response.text)
        self.assertNotIn("Traceback", response.text)
        result = response.json()["discovery_result"]
        self.assertEqual(result["assessment_status"], status)
        self.assertEqual(result["status"], "complete" if http == 200 else "incomplete")
        self.assertEqual(result["failed_major_count"], failures)
        self.assertEqual(result["total_matches"], len(result["recommendations"]))
        if http != 200:
            self.persist.assert_not_called()
            self.assertTrue(result["message"])
        else:
            self.persist.assert_called_once()
        return result

    def test_gd01_valid_empty(self):
        self.payload["micro_motives"] = ["MED-001"]
        self.assertEqual(self.check(200, "ok_no_matches")["recommendations"], [])

    def test_gd02_scores_and_order_match_b939cfc(self):
        # Captured from the locked deploy HEAD before TECH-01.
        rows = self.check(200, "ok_with_matches")["recommendations"]
        self.assertEqual([(r["major_id"], r["fit_score"]) for r in rows],
                         [(2, 43.2), (1, 38.1), (3, 34.9)])

    def test_equal_no_evidence_preserves_and_persists_other_healthy_recommendations(self):
        inputs = (
            self.payload["micro_motives"],
            self.payload["sjt_answers"],
            self.payload["conjoint_choices"],
        )
        baseline = self.engine.discover_individuality(*inputs)
        target_id = baseline["discovered_majors"][0]["major_id"]
        target_key, target = next((key, row) for key, row in self.engine.majors_db.items()
                                  if str(row["id"]) == str(target_id))
        flat_strategy = dict(target)
        flat_strategy["strategy_weights"] = [[.5] * 5 for _ in range(25)]

        with patch.dict(self.engine.majors_db, {target_key: flat_strategy}):
            response = self.client.post("/api/v2/darkhorse/discover", json=self.payload)

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        result = body["discovery_result"]
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["assessment_status"], "incomplete")
        self.assertEqual(result["failed_major_count"], 0)
        self.assertEqual(result["input_issues"], [])
        self.assertTrue(result["incomplete_assessments"])
        self.assertEqual(result["incomplete_assessments"][0]["reason"], "equal_no_evidence")
        healthy_ids = [row["major_id"] for row in result["recommendations"]]
        self.assertTrue(healthy_ids)
        self.assertNotIn(target_id, healthy_ids)
        self.assertTrue(body["operational_result_persisted"])
        self.persist.assert_called_once()
        stored_session_id, stored_recommendations = self.persist.call_args.args
        self.assertEqual(stored_session_id, 8)
        self.assertEqual([row["major_id"] for row in stored_recommendations], healthy_ids)

    def test_partial_engine_failure_status_is_http_500_even_with_zero_failure_count(self):
        partial = {
            "assessment_status": "partial_engine_failure",
            "failed_major_count": 0,
            "input_issues": [],
            "discovered_majors": [],
            "incomplete_assessments": [],
            "s_assessment": {"status": "complete"},
            "method": {},
            "summary": {},
        }
        with patch.object(self.engine, "discover_individuality", return_value=partial):
            response = self.client.post("/api/v2/darkhorse/discover", json=self.payload)

        self.assertEqual(response.status_code, 500, response.text)
        result = response.json()["discovery_result"]
        self.assertEqual(result["assessment_status"], "partial_engine_failure")
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["failed_major_count"], 0)
        self.assertFalse(response.json()["operational_result_persisted"])
        self.persist.assert_not_called()

    def test_engine_incomplete_preserves_and_persists_only_rankable_recommendations(self):
        healthy = {
            "major_id": 701,
            "major_name_fa": "رشته سالم",
            "realm_fa": "حوزه",
            "individuality_fit": {
                "score": 76.0,
                "level": "high",
                "raw_components": {"m_score": 70.0, "v_score": 80.0},
                "evidence": {},
            },
        }
        nonrankable = {
            "major_id": 702,
            "major_name_fa": "رشته ناقص",
            "individuality_fit": {
                "score": None,
                "level": "insufficient",
                "raw_components": {"m_score": 60.0, "v_score": None},
                "evidence": {},
            },
        }
        incomplete = {
            "assessment_status": "incomplete",
            "failed_major_count": 0,
            "input_issues": [],
            "discovered_majors": [healthy, nonrankable],
            "incomplete_assessments": [{"major_id": 702, "reason": "no_rankable_score"}],
            "s_assessment": {"status": "incomplete"},
            "method": {},
            "summary": {},
        }
        with patch.object(self.engine, "discover_individuality", return_value=incomplete):
            with patch("main_v2.attach_strategy_value_alternatives",
                      side_effect=lambda _engine, majors, *_args: majors):
                response = self.client.post("/api/v2/darkhorse/discover", json=self.payload)

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        result = body["discovery_result"]
        self.assertEqual(result["assessment_status"], "incomplete")
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual([row["major_id"] for row in result["recommendations"]], [701])
        self.assertEqual(result["total_matches"], 1)
        self.assertTrue(body["operational_result_persisted"])
        self.persist.assert_called_once()
        stored_session_id, stored_recommendations = self.persist.call_args.args
        self.assertEqual(stored_session_id, 8)
        self.assertEqual([row["major_id"] for row in stored_recommendations], [701])

    def test_engine_incomplete_without_recommendations_returns_200_without_persistence(self):
        incomplete = {
            "assessment_status": "incomplete",
            "failed_major_count": 0,
            "input_issues": [],
            "discovered_majors": [],
            "incomplete_assessments": [{"major_id": 703, "reason": "no_rankable_score"}],
            "s_assessment": {"status": "incomplete"},
            "method": {},
            "summary": {},
        }
        with patch.object(self.engine, "discover_individuality", return_value=incomplete):
            with patch("main_v2.attach_strategy_value_alternatives",
                      side_effect=lambda _engine, majors, *_args: majors):
                response = self.client.post("/api/v2/darkhorse/discover", json=self.payload)

        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        result = body["discovery_result"]
        self.assertEqual(result["assessment_status"], "incomplete")
        self.assertEqual(result["status"], "incomplete")
        self.assertEqual(result["recommendations"], [])
        self.assertEqual(result["total_matches"], 0)
        self.assertFalse(body["operational_result_persisted"])
        self.persist.assert_not_called()

    def test_gd07_duplicate_evidence(self):
        self.payload["micro_motives"] = [" med-001 ", "MED-001", "MED-002"]
        row, = self.check(200, "ok_with_matches")["recommendations"]
        self.assertEqual(row["fit_score"], 38.1)
        self.assertEqual([r["code"] for r in row["evidence"]["micro_motives_matched"]],
                         ["MED-001", "MED-002"])

    def test_gd08_invalid_m(self):
        for codes in ([], ["unknown"], ["MED-001", "MED-002", "unknown"], [None], [5], [{}], [[]], [" "]):
            with self.subTest(codes=codes):
                self.payload["micro_motives"] = codes
                self.assertIn("micro_motives", self.check(422, "incomplete_input")["input_issues"])

    def test_gd09_to_gd11_input_checked_even_without_m_overlap_gate(self):
        for field in ("sjt_answers", "conjoint_choices"):
            for codes in (["MED-001"], ["MED-001", "MED-002"]):
                with self.subTest(field=field, codes=codes), patch.dict(self.payload, {field: {}, "micro_motives": codes}):
                    self.assertIn(field, self.check(422, "incomplete_input")["input_issues"])

    def test_schema_error_is_structured(self):
        self.payload["conjoint_choices"]["conj_1"] = 1
        self.check(422, "incomplete_input")

    def test_gd12_gd13_failure_never_becomes_complete(self):
        original = self.engine._compute_m_score
        for failed in ({1}, {1, 2, 3}, set(self.engine.majors_db)):
            def score(codes, major):
                if major["id"] in failed:
                    raise RuntimeError("private_fixture.py")
                return original(codes, major)

            count = sum(self.engine.majors_db[k]["motive_driven"] for k in failed)
            with self.subTest(count=count), patch.object(self.engine, "_compute_m_score", score), \
                    self.assertLogs("darkhorse_engine_final", level="ERROR"):
                result = self.check(500, "partial_engine_failure", count)
                self.assertEqual(result["total_matches"], 2 if count == 1 else 0)
                self.assertIn("اختلال", result["message"])
