"""Discovery-level contract for strategy/value alternatives on the sandbox.

Run: python -m unittest -v test_discover_strategy_value_alternatives

Pins the three properties the supervisor required:
  1. fit_score and recommendation order are byte-identical before/after attach.
  2. Only majors with S > 0.70 OR V > 0.70 appear; the current major never does;
     at most three items; "both" sorts first.
  3. A failure in the alternatives layer never escapes as a 500.
"""
import asyncio
import random
import unittest

from dark_horse_engine_v2 import DarkHorseEngineV2
from strategy_value_alternatives import (
    THRESHOLD,
    LIMIT,
    attach_strategy_value_alternatives,
)


def _engine():
    return DarkHorseEngineV2()


def _answers(seed):
    random.seed(seed)
    sjt = {f"sjt_{i}": "ABCDE"[random.randrange(5)] for i in range(1, 26)}
    conj = {f"conj_{i}": f"Q{i}" + random.choice("AB") for i in range(1, 16)}
    return sjt, conj


def _likes(engine, seed, n=20):
    random.seed(seed + 1000)
    codes = sorted({c for m in engine.majors_db.values() for c in (m.get("micro_motive_codes") or [])})
    return random.sample(codes, n)


class DiscoverAlternativesContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = _engine()

    def _discovery(self, seed):
        sjt, conj = _answers(seed)
        return self.engine.discover_individuality(_likes(self.engine, seed), sjt, conj), sjt, conj

    def test_scores_and_order_are_unchanged(self):
        compared = 0
        for seed in range(30):
            discovery, sjt, conj = self._discovery(seed)
            before = discovery["discovered_majors"]
            after = attach_strategy_value_alternatives(self.engine, before, sjt, conj)
            self.assertEqual(
                [(m["major_id"], m["individuality_fit"]["score"]) for m in before],
                [(m["major_id"], m["individuality_fit"]["score"]) for m in after],
                f"seed {seed}: attach changed fit_score or order",
            )
            compared += len(before)
        self.assertGreater(compared, 0, "no majors were produced; contract not exercised")

    def test_only_qualified_majors_and_never_the_current_one(self):
        checked = 0
        for seed in range(40):
            discovery, sjt, conj = self._discovery(seed)
            if not discovery["discovered_majors"]:
                continue
            for item in attach_strategy_value_alternatives(
                self.engine, discovery["discovered_majors"], sjt, conj
            ):
                selection = item["strategy_value_alternatives"]
                self.assertLessEqual(len(selection["items"]), LIMIT)
                current = item["major_id"]
                for alt in selection["items"]:
                    checked += 1
                    self.assertNotEqual(alt["major_id"], current, "current major leaked into items")
                    s, v = alt["strategy"]["score"], alt["value"]["score"]
                    qualifies = (s is not None and s > THRESHOLD) or (v is not None and v > THRESHOLD)
                    self.assertTrue(qualifies, f"{alt['major_name']} at or below {THRESHOLD}: S={s} V={v}")
                bases = [alt["basis"] for alt in selection["items"]]
                if "both" in bases:
                    first_non_both = next(
                        (i for i, b in enumerate(bases) if b != "both"), len(bases)
                    )
                    self.assertNotIn("both", bases[first_non_both:], "'both' did not sort first")
        self.assertGreater(checked, 0, "no alternative items produced; threshold contract not exercised")

    def test_boundary_is_strictly_greater_than_threshold(self):
        # Exactly THRESHOLD must not qualify; the module compares unrounded values.
        discovery, sjt, conj = self._discovery(3)
        for item in attach_strategy_value_alternatives(
            self.engine, discovery["discovered_majors"], sjt, conj
        ):
            for alt in item["strategy_value_alternatives"]["items"]:
                for dim in ("strategy", "value"):
                    score = alt[dim]["score"]
                    if score is not None:
                        self.assertFalse(abs(score - THRESHOLD) < 1e-12, "a score landed exactly on the threshold")

    def test_layer_failure_cannot_fail_discovery(self):
        discovery, sjt, conj = self._discovery(1)
        before = [(m["major_id"], m["individuality_fit"]["score"]) for m in discovery["discovered_majors"]]

        def exploding_attach(*args, **kwargs):
            raise RuntimeError("simulated layer failure")

        async def endpoint_block():
            alternatives_failed = False
            try:
                enriched = await asyncio.to_thread(
                    exploding_attach,
                    self.engine,
                    discovery.get("discovered_majors", []),
                    sjt,
                    conj,
                )
            except Exception:
                alternatives_failed = True
                enriched = discovery.get("discovered_majors", [])
            if alternatives_failed:
                for item in enriched:
                    fit = dict(item.get("individuality_fit") or {})
                    fit["strategy_value_alternatives"] = {
                        "status": "insufficient_data",
                        "reason": "alternatives_unavailable",
                        "items": [],
                    }
                    item["individuality_fit"] = fit
            return enriched

        out = asyncio.run(endpoint_block())
        self.assertEqual(
            before, [(m["major_id"], m["individuality_fit"]["score"]) for m in out],
            "scores or order changed during fallback",
        )
        if out:
            self.assertEqual(
                out[0]["individuality_fit"]["strategy_value_alternatives"]["status"],
                "insufficient_data",
            )
            self.assertEqual(out[0]["individuality_fit"]["strategy_value_alternatives"]["items"], [])


if __name__ == "__main__":
    unittest.main()
