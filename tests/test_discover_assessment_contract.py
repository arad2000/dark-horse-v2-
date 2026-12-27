"""Contract tests for POST /api/v2/darkhorse/discover assessment outcomes.

The endpoint function is compiled from main_v2.py's AST so these focused tests
need neither the application startup/router dependencies nor a database.
"""
import ast
import asyncio
import copy
import logging
from pathlib import Path
import unittest
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
SOURCE_PATH = ROOT / "main_v2.py"
SOURCE = SOURCE_PATH.read_text(encoding="utf-8")
TREE = ast.parse(SOURCE, filename=str(SOURCE_PATH))


def _function(name):
    return next(
        node for node in TREE.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == name
    )


def _valid_answers():
    sjt = {f"sjt_{number}": "C" for number in range(1, 26)}
    conjoint = {f"conj_{number}": f"Q{number}A" for number in range(1, 16)}
    return sjt, conjoint


class _RequestModel:
    def __init__(self, **values):
        self.__dict__.update(values)


class _HTTPException(Exception):
    def __init__(self, status_code, detail):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class _Engine:
    def __init__(self, discovered):
        self.discovered = discovered
        self.called = False

    def discover_individuality(self, *_args):
        self.called = True
        return {
            "discovered_majors": self.discovered,
            "method": {"scoring": "fixture"},
            "summary": {"total_majors_analyzed": 1},
            "next_step": "next",
        }


def _major_fixture():
    return {
        "major_id": 7,
        "major_name_fa": "رشتهٔ آزمایشی",
        "individuality_fit": {
            "score": 81.5,
            "level": "high",
            "market_demand_level": None,
            "raw_components": {"m_score": 50, "s_score": 80, "v_score": 90},
            "evidence": {},
            "personalized_description": "",
            "strategy_value_alternatives": [],
            "alternative_paths": [],
        },
    }


def _endpoint_context(discovered=None):
    helper = copy.deepcopy(_function("_discover_input_issues"))
    route = copy.deepcopy(_function("discover_v2"))
    route.decorator_list = []
    persisted = []

    def persist(_req, request, *, user_id=None):
        persisted.append(request)
        return "session-uuid-1234", 17

    namespace = {
        "asyncio": asyncio,
        "logger": logging.getLogger("discover-contract-test"),
        "HTTPException": _HTTPException,
        "DiscoverAssessmentRequest": object,
        "Request": object,
        "DarkHorseDiscoverRequest": _RequestModel,
        "_authenticated_user_id": lambda _req: None,
        "_persist_discovery_session": persist,
        "_persist_major_results": lambda _session_id, _recommendations: True,
        "attach_strategy_value_alternatives": lambda _engine, rows, *_answers: rows,
        "ALTERNATIVES_METHOD": "fixture",
    }
    module = ast.Module(body=[helper, route], type_ignores=[])
    exec(compile(module, str(SOURCE_PATH), "exec"), namespace)

    engine = _Engine(list(discovered or []))
    req = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(engine=engine)))
    return namespace, req, engine, persisted


def _request_payload(sjt_answers=None, conjoint_choices=None):
    valid_sjt, valid_conjoint = _valid_answers()
    return SimpleNamespace(
        micro_motives=["MICROM-001"],
        sjt_answers=valid_sjt if sjt_answers is None else sjt_answers,
        conjoint_choices=valid_conjoint if conjoint_choices is None else conjoint_choices,
        session_id=None,
    )


class DiscoverAssessmentContractTest(unittest.IsolatedAsyncioTestCase):
    def test_discover_route_declares_http_200_and_permissive_s_v_fields(self):
        route = _function("discover_v2")
        self.assertEqual(len(route.decorator_list), 1)
        decorator = route.decorator_list[0]
        self.assertIsInstance(decorator, ast.Call)
        self.assertEqual(ast.unparse(decorator.func), "app.post")
        self.assertEqual(ast.literal_eval(decorator.args[0]), "/api/v2/darkhorse/discover")
        self.assertEqual(
            ast.literal_eval(next(k.value for k in decorator.keywords if k.arg == "status_code")),
            200,
        )
        self.assertEqual(ast.unparse(route.args.args[0].annotation), "DiscoverAssessmentRequest")

        model = next(
            node for node in TREE.body
            if isinstance(node, ast.ClassDef) and node.name == "DiscoverAssessmentRequest"
        )
        fields = {
            target.id: ast.unparse(node.annotation)
            for node in model.body if isinstance(node, ast.AnnAssign)
            for target in [node.target] if isinstance(target, ast.Name)
        }
        self.assertEqual(fields["sjt_answers"], "Any")
        self.assertEqual(fields["conjoint_choices"], "Any")

    async def test_complete_assessment_with_matches(self):
        namespace, req, engine, _persisted = _endpoint_context([_major_fixture()])
        response = await namespace["discover_v2"](_request_payload(), req)
        result = response["discovery_result"]
        self.assertTrue(engine.called)
        self.assertEqual(result["assessment_status"], "ok_with_matches")
        self.assertEqual(result["total_matches"], 1)
        self.assertEqual(len(result["recommendations"]), 1)

    async def test_complete_assessment_without_matches(self):
        namespace, req, engine, _persisted = _endpoint_context([])
        response = await namespace["discover_v2"](_request_payload(), req)
        result = response["discovery_result"]
        self.assertTrue(engine.called)
        self.assertEqual(result["assessment_status"], "ok_no_matches")
        self.assertEqual(result["recommendations"], [])

    async def test_missing_or_invalid_s_and_v_return_incomplete_input_without_scoring(self):
        sjt, conjoint = _valid_answers()
        del sjt["sjt_2"]
        sjt["sjt_3"] = "F"
        del conjoint["conj_4"]
        conjoint["conj_5"] = "Q2A"

        namespace, req, engine, _persisted = _endpoint_context([_major_fixture()])
        response = await namespace["discover_v2"](_request_payload(sjt, conjoint), req)
        result = response["discovery_result"]
        issues = {
            (issue["field"], issue.get("key"), issue["issue"])
            for issue in result["input_issues"]
        }

        self.assertFalse(engine.called, "invalid S/V input must not reach scoring")
        self.assertEqual(result["assessment_status"], "incomplete_input")
        self.assertEqual(result["recommendations"], [])
        self.assertTrue({
            ("sjt_answers", "sjt_2", "missing"),
            ("sjt_answers", "sjt_3", "invalid"),
            ("conjoint_choices", "conj_4", "missing"),
            ("conjoint_choices", "conj_5", "invalid"),
        }.issubset(issues))

    async def test_non_object_s_or_v_payload_is_reported_and_safely_persisted(self):
        namespace, req, engine, persisted = _endpoint_context([_major_fixture()])
        response = await namespace["discover_v2"](
            _request_payload(["A"], "Q1A"), req
        )
        result = response["discovery_result"]

        self.assertFalse(engine.called)
        self.assertEqual(result["assessment_status"], "incomplete_input")
        self.assertEqual(
            {issue["field"] for issue in result["input_issues"]},
            {"sjt_answers", "conjoint_choices"},
        )
        self.assertEqual(persisted[0].sjt_answers, {})
        self.assertEqual(persisted[0].conjoint_choices, {})

    async def test_incomplete_input_is_still_reported_when_engine_is_unavailable(self):
        namespace, req, _engine, _persisted = _endpoint_context([])
        req.app.state.engine = None
        response = await namespace["discover_v2"](
            _request_payload({}, _valid_answers()[1]), req
        )
        self.assertEqual(response["discovery_result"]["assessment_status"], "incomplete_input")


if __name__ == "__main__":
    unittest.main(verbosity=2)
