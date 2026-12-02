"""Public feedback API for Dark Horse V2.

Collects post-journey ratings for product optimization. Does not affect
live scoring formulas. Creates a minimal operational session so feedback
can attach to the hybrid UserFeedback table.
"""
from __future__ import annotations

import json
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/v1", tags=["feedback"])


class FeedbackRequest(BaseModel):
    exam_code: str | None = None
    exam_date: str | None = None
    suggested_major: str | None = None
    suggested_score: float | None = None
    major_fit: int | None = Field(default=None, ge=1, le=5)
    motive_accuracy: int | None = Field(default=None, ge=1, le=5)
    strategy_fit: int | None = Field(default=None, ge=1, le=5)
    value_fit: int | None = Field(default=None, ge=1, le=5)
    nps: int | None = Field(default=None, ge=0, le=10)
    desired_major: str | None = None
    comments: str | None = None
    submitted_at: str | None = None
    email: str | None = None
    contact_for_research: bool = False
    # Raw answers the ten-question form collects. Declared as strings because the
    # client sends the words the person chose, and normalising them to numbers
    # here is exactly what lost the distinction between "maybe" and "yes".
    would_recommend_verbatim: str | None = None
    motivation_ranking: str | None = None
    motivation_pay_individuality: str | None = None
    motivation_pay_career: str | None = None
    innovation_score: int | None = Field(default=None, ge=1, le=5)
    admission_usefulness: int | None = Field(default=None, ge=1, le=5)
    results_fit: int | None = Field(default=None, ge=1, le=5)
    # Q5 "how much do you want to see the career future?" — its own answer.
    career_interest: int | None = Field(default=None, ge=1, le=5)


MAX_FEEDBACK_PAYLOAD_BYTES = 32 * 1024


async def _read_feedback_json_limited(request: Request) -> dict[str, Any]:
    """Read bounded JSON for both feedback routes before parsing/normalizing it."""
    declared_length = request.headers.get("content-length")
    if declared_length is not None:
        try:
            declared_bytes = int(declared_length)
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail="invalid feedback content length") from exc
        if declared_bytes < 0:
            raise HTTPException(status_code=400, detail="invalid feedback content length")
        if declared_bytes > MAX_FEEDBACK_PAYLOAD_BYTES:
            raise HTTPException(status_code=413, detail="feedback payload exceeds the 32 KiB limit")

    raw = bytearray()
    try:
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > MAX_FEEDBACK_PAYLOAD_BYTES:
                raise HTTPException(status_code=413, detail="feedback payload exceeds the 32 KiB limit")
        body = json.loads(bytes(raw))
    except HTTPException:
        raise
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(status_code=400, detail="invalid feedback JSON") from exc

    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="invalid feedback body")
    return body


def _clamp_1_5(value: int | None) -> int | None:
    if value is None:
        return None
    return max(1, min(5, int(value)))


def _star(value: Any) -> int | None:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return None
    if n < 1:
        return None
    return max(1, min(5, n))


def _star_strict(value: Any) -> int | None:
    """A 1..5 rating, or None. Never silently clamps.

    ``_star`` clamps out-of-range answers down to 5, which turns a corrupted or
    mis-scaled client value into a plausible-looking rating. For the per-question
    signals that is worse than having no answer, so out-of-range is dropped and
    left visible as missing.
    """
    try:
        n = int(value)
    except (TypeError, ValueError):
        return None
    if isinstance(value, bool):
        return None
    if not 1 <= n <= 5:
        return None
    return n


def _choice(value: Any, allowed: tuple[str, ...]) -> str | None:
    """Return the answer the person actually gave, or None.

    Deliberately not mapped onto a scale: "maybe" is not a weak "yes", and
    converting it loses exactly the information this is meant to keep.
    """
    if isinstance(value, str):
        v = value.strip().lower()
        if v in allowed:
            return v
    return None


def _yes_no(value: Any) -> str | None:
    """Keep a yes/no answer as a word, not as a boolean that cannot say "shaky"."""
    if value is True:
        return "yes"
    if value is False:
        return "no"
    if isinstance(value, str):
        v = value.strip().lower()
        if v in ("yes", "no"):
            return v
    return None


def _nps_from_yes_maybe_no(value: Any) -> int | None:
    if value == "yes":
        return 10
    if value == "maybe":
        return 7
    if value == "no":
        return 2
    return None


def normalize_feedback_body(body: dict[str, Any]) -> FeedbackRequest:
    """Accept both modern /api/v1/feedback and legacy app.js /api/feedback/submit shapes."""
    nested = body.get("feedback")
    if isinstance(nested, dict):
        comment_bits: list[str] = []
        if nested.get("q9"):
            comment_bits.append(str(nested.get("q9")).strip())
        for key, label in (
            ("q6", "need_traditional"),
            ("q7", "pay_for_individuality"),
            ("q8", "pay_for_career"),
        ):
            if nested.get(key) is not None:
                comment_bits.append(f"{label}={nested.get(key)}")
        if nested.get("q10") is not None:
            comment_bits.append(f"innovation_score={nested.get('q10')}")
        if body.get("likedCodes") is not None:
            comment_bits.append(f"liked_codes={body.get('likedCodes')}")
        if body.get("strategyAnswers") is not None:
            comment_bits.append(f"strategy_answers={body.get('strategyAnswers')}")
        if body.get("valueAnswers") is not None:
            comment_bits.append(f"value_answers={body.get('valueAnswers')}")
        if body.get("session_id"):
            comment_bits.append(f"client_session={body.get('session_id')}")
        # Each question keeps its own home. The legacy columns below are still
        # populated so existing readers keep working, but nothing is *only*
        # available as an average or as text from here on.
        return FeedbackRequest(
            exam_code=body.get("exam_code"),
            suggested_major=body.get("suggested_major"),
            # Historical columns, kept for compatibility.
            major_fit=_star(nested.get("q1")),
            motive_accuracy=_star(nested.get("q2")),
            strategy_fit=_star(nested.get("q4")),
            value_fit=_star(nested.get("q5")) or _star(nested.get("q10")),
            nps=_nps_from_yes_maybe_no(nested.get("q3")),
            # Faithful, per-question signals.
            results_fit=_star_strict(nested.get("q2")),
            career_interest=_star_strict(nested.get("q5")),
            admission_usefulness=_star_strict(nested.get("q4")),
            innovation_score=_star_strict(nested.get("q10")),
            would_recommend_verbatim=_choice(nested.get("q3"), ("yes", "maybe", "no")),
            motivation_ranking=_yes_no(nested.get("q6")),
            motivation_pay_individuality=_choice(nested.get("q7"), ("yes", "maybe", "no")),
            motivation_pay_career=_choice(nested.get("q8"), ("yes", "maybe", "no")),
            comments=" | ".join(comment_bits) if comment_bits else None,
            submitted_at=body.get("timestamp") or body.get("submitted_at"),
            contact_for_research=False,
        )
    return FeedbackRequest.model_validate(body)


def persist_feedback(req: FeedbackRequest) -> dict[str, Any]:
    from database import is_configured
    from operational_store import OperationalStore

    if not is_configured():
        raise HTTPException(status_code=503, detail="DATABASE_URL is not configured")

    ratings = [r for r in (req.major_fit, req.motive_accuracy, req.strategy_fit, req.value_fit) if r is not None]
    satisfaction = _clamp_1_5(req.major_fit)
    accuracy = _clamp_1_5(int(round(sum(ratings) / len(ratings))) if ratings else None)

    payload = req.model_dump()
    comment_parts: list[str] = []
    if req.comments:
        comment_parts.append(req.comments.strip())
    if req.desired_major:
        comment_parts.append(f"desired_major={req.desired_major.strip()}")
    if req.suggested_major:
        comment_parts.append(f"suggested_major={req.suggested_major}")
    if req.nps is not None:
        comment_parts.append(f"nps={req.nps}")
    comment_parts.append("payload=" + json.dumps(payload, ensure_ascii=False))
    comments = " | ".join(comment_parts)[:4000]

    store = OperationalStore()
    session = store.create_session(
        micro_motives=["FEEDBACK_ONLY"],
        sjt_answers={},
        conjoint_choices={
            "source": "feedback_form",
            "exam_code": req.exam_code,
            "suggested_major": req.suggested_major,
        },
        session_uuid=str(uuid4()),
    )
    # "maybe" is not a yes. When the verbatim answer is known, only an explicit
    # yes sets the boolean; otherwise fall back to the historical NPS rule so
    # other callers keep their previous behaviour.
    if req.would_recommend_verbatim is not None:
        would_recommend = req.would_recommend_verbatim == "yes"
    else:
        would_recommend = req.nps is not None and req.nps >= 7

    row = store.save_feedback(
        session.id,
        satisfaction_score=satisfaction,
        accuracy_rating=accuracy,
        comments=comments,
        would_recommend=would_recommend,
        contact_for_research=bool(req.contact_for_research),
        email=(req.email or None),
        would_recommend_verbatim=req.would_recommend_verbatim,
        motivation_ranking=req.motivation_ranking,
        motivation_pay_individuality=req.motivation_pay_individuality,
        motivation_pay_career=req.motivation_pay_career,
        innovation_score=req.innovation_score,
        admission_usefulness=req.admission_usefulness,
        results_fit=req.results_fit,
        career_interest=req.career_interest,
        payload=json.dumps(payload, ensure_ascii=False),
    )
    return {
        "ok": True,
        "feedback_id": row.id,
        "session_id": session.id,
        "session_uuid": session.session_uuid,
    }


@router.post("/feedback")
async def submit_feedback(request: Request) -> dict[str, Any]:
    """Store feedback for later analysis / system optimization."""
    try:
        body = await _read_feedback_json_limited(request)
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="invalid feedback body")
        req = normalize_feedback_body(body)
        return persist_feedback(req)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"feedback save failed: {exc}") from exc


@router.get("/feedback/health")
def feedback_health() -> dict[str, str]:
    return {"status": "ok", "endpoint": "/api/v1/feedback"}


# Legacy aliases used by older app.js builds still on user devices / APK.
legacy_router = APIRouter(tags=["feedback-legacy"])


@legacy_router.post("/api/feedback/submit")
async def legacy_submit_feedback(request: Request) -> dict[str, Any]:
    try:
        body = await _read_feedback_json_limited(request)
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="invalid feedback body")
        req = normalize_feedback_body(body)
        result = persist_feedback(req)
        return {"ok": True, "saved": True, **result}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"feedback save failed: {exc}") from exc
