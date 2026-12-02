"""The feedback form must record what the person actually answered.

The bug this guards against: the ten-question form's answers were folded into
columns meant for a different six-question form, so

* "شاید" was stored and displayed as "بله" (would_recommend = nps >= 7),
* Q9 (innovation) was written into ``value_fit``,
* Q4 (admission usefulness) was written into ``strategy_fit``,
* Q6/Q7/Q8 existed only as text inside ``comments``.

Every assertion here is about intent being recoverable afterwards. A test that
only checks "a row was written" would have passed the whole time.
"""
import json
import unittest

from feedback_api import normalize_feedback_body


def in_app_body(**answers):
    """The exact shape app.js/submitFeedback posts."""
    return {
        "session_id": "838b3f8b-51bc-4b47-ad5a-82117cc37298",
        "timestamp": "2026-12-01T22:51:58.000Z",
        "likedCodes": 41,
        "strategyAnswers": 25,
        "valueAnswers": 15,
        "feedback": answers,
    }


class VerbatimRecommendationTest(unittest.TestCase):
    def test_maybe_is_not_yes(self):
        """The reported defect. These must differ, and only yes is a yes."""
        maybe = normalize_feedback_body(in_app_body(q3="maybe"))
        yes = normalize_feedback_body(in_app_body(q3="yes"))
        no = normalize_feedback_body(in_app_body(q3="no"))

        self.assertEqual(maybe.would_recommend_verbatim, "maybe")
        self.assertEqual(yes.would_recommend_verbatim, "yes")
        self.assertEqual(no.would_recommend_verbatim, "no")

        # The historical boolean keeps its NPS meaning for other readers...
        self.assertEqual(maybe.nps, 7)
        self.assertEqual(yes.nps, 10)
        self.assertEqual(no.nps, 2)
        # ...but the verbatim field is what distinguishes them.

    def test_unknown_answer_is_not_invented(self):
        rec = normalize_feedback_body(in_app_body())
        self.assertIsNone(rec.would_recommend_verbatim)
        self.assertIsNone(rec.nps)

    def test_junk_answer_is_rejected_not_coerced(self):
        rec = normalize_feedback_body(in_app_body(q3="بله"))
        self.assertIsNone(rec.would_recommend_verbatim)


class MotivationSignalsTest(unittest.TestCase):
    def test_the_reported_row_is_recoverable(self):
        """The real submission: ratings 3/3, recommend no, innovation 4."""
        rec = normalize_feedback_body(in_app_body(
            q1=3, q2=3, q3="no", q4=4, q5=2,
            q6="no", q7="no", q8="no", q10=4,
        ))
        self.assertEqual(rec.major_fit, 3)
        self.assertEqual(rec.results_fit, 3)
        self.assertEqual(rec.would_recommend_verbatim, "no")
        self.assertEqual(rec.innovation_score, 4)
        self.assertEqual(rec.admission_usefulness, 4)
        # The three "no"s that say the product is not something they would pay for.
        self.assertEqual(rec.motivation_ranking, "no")
        self.assertEqual(rec.motivation_pay_individuality, "no")
        self.assertEqual(rec.motivation_pay_career, "no")

    def test_innovation_is_not_folded_into_value_fit_only(self):
        rec = normalize_feedback_body(in_app_body(q10=4))
        self.assertEqual(rec.innovation_score, 4)
        self.assertEqual(rec.value_fit, 4)  # legacy column still populated

    def test_admission_usefulness_is_its_own_answer(self):
        rec = normalize_feedback_body(in_app_body(q4=2, q5=5))
        self.assertEqual(rec.admission_usefulness, 2)
        self.assertEqual(rec.strategy_fit, 2)  # legacy column
        self.assertNotEqual(rec.admission_usefulness, rec.value_fit)

    def test_pay_answers_keep_maybe(self):
        rec = normalize_feedback_body(in_app_body(q7="maybe", q8="no"))
        self.assertEqual(rec.motivation_pay_individuality, "maybe")
        self.assertEqual(rec.motivation_pay_career, "no")

    def test_career_interest_is_q5_and_never_value_fit(self):
        """Q5 must be recoverable on its own, and must not be guessed."""
        rec = normalize_feedback_body(in_app_body(q5=2, q10=4))
        self.assertEqual(rec.career_interest, 2)
        self.assertEqual(rec.innovation_score, 4)
        # value_fit still prefers q5 for historical readers, which is exactly why
        # it cannot be used to reconstruct q5.
        self.assertEqual(rec.value_fit, 2)

    def test_career_interest_is_missing_when_q5_was_not_answered(self):
        """No invented answer: absent q5 stays None even if other answers exist.

        Every other question is answered here on purpose — with only q10 present
        a fallback to q10 would still produce None, so the test would pass while
        the bug was live.
        """
        rec = normalize_feedback_body(in_app_body(
            q1=4, q2=3, q3="no", q4=2, q6="no", q7="maybe", q8="yes", q10=4,
        ))
        self.assertIsNone(rec.career_interest)
        self.assertEqual(rec.value_fit, 4)  # the fallback, not a Q5 answer
        self.assertEqual(rec.major_fit, 4)  # q1 answered: a q1 fallback would leak

    def test_career_interest_is_dropped_out_of_range(self):
        rec = normalize_feedback_body(in_app_body(q5=9))
        self.assertIsNone(rec.career_interest)

    def test_out_of_range_rating_is_dropped_not_clamped(self):
        """9 is not a 5. Recording it as 5 would invent a positive answer."""
        rec = normalize_feedback_body(in_app_body(q10=9, q4=0))
        self.assertIsNone(rec.innovation_score)
        self.assertIsNone(rec.admission_usefulness)
        # The legacy column still clamps, unchanged, for old readers.
        self.assertEqual(rec.value_fit, 5)


class WriterTest(unittest.TestCase):
    def test_save_feedback_accepts_and_writes_the_new_columns(self):
        """The store must persist them, not just accept the keyword."""
        import inspect

        from operational_store import OperationalStore

        sig = inspect.signature(OperationalStore.save_feedback)
        for field in ("would_recommend_verbatim", "motivation_ranking",
                      "motivation_pay_individuality", "motivation_pay_career",
                      "innovation_score", "admission_usefulness",
                      "results_fit", "career_interest", "payload"):
            self.assertIn(field, sig.parameters, field + " missing from save_feedback")

        source = inspect.getsource(OperationalStore.save_feedback)
        for field in ("would_recommend_verbatim", "innovation_score",
                      "career_interest", "admission_usefulness", "payload"):
            self.assertIn(f'("{field}", {field})', source,
                          field + " is accepted but never assigned to the row")

    def test_maybe_sets_the_boolean_only_when_no_verbatim_answer(self):
        """Existing callers without the new field keep the old NPS behaviour."""
        import inspect

        from feedback_api import persist_feedback

        source = inspect.getsource(persist_feedback)
        self.assertIn('req.would_recommend_verbatim == "yes"', source)
        self.assertIn("req.nps >= 7", source)
        self.assertLess(source.index("req.would_recommend_verbatim is not None"),
                        source.index("req.nps >= 7"),
                        "the verbatim answer must take precedence over the NPS rule")


if __name__ == "__main__":
    unittest.main()
