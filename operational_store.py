"""Dark Horse V2 — operational persistence service for the Hybrid architecture.

This module persists only operational/user data. It never selects PostgreSQL as the
scoring source and never mutates reference JSON. It is deliberately usable while
POSTGRES_RUNTIME_CUTOVER_APPROVED remains False.
"""

from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Iterator
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from database import SessionLocal
from models import (
    AuditLog,
    BranchRecommendation,
    DiscoveryResult,
    Major,
    SchoolBranch,
    UserFeedback,
    UserSession,
)
from operational_contract import (
    validate_branch_payload,
    validate_discovery_payload,
    validate_session_payload,
)


class OperationalStore:
    """Transactional store for sessions, results, recommendations and feedback."""

    def __init__(self, session_factory=None):
        resolved = SessionLocal if session_factory is None else session_factory
        if resolved is None:
            raise RuntimeError("DATABASE_URL is not configured")
        self._session_factory = resolved

    @contextmanager
    def transaction(self) -> Iterator[Session]:
        """Yield a session and commit atomically; rollback on any exception."""
        db = self._session_factory()
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def create_session(
        self,
        micro_motives: list[str],
        sjt_answers: dict[str, Any],
        conjoint_choices: dict[str, Any],
        *,
        user_id: int | None = None,
        session_uuid: str | None = None,
        user_ip: str | None = None,
        user_agent: str | None = None,
        language_preference: str = "fa",
    ) -> UserSession:
        validate_session_payload(micro_motives, sjt_answers, conjoint_choices)
        with self.transaction() as db:
            requested_uuid = session_uuid or str(uuid4())
            existing = db.scalar(select(UserSession).where(UserSession.session_uuid == requested_uuid))
            if existing is not None:
                if user_id is not None and existing.user_id not in (None, user_id):
                    raise ValueError("session_uuid belongs to another user")
                if user_id is not None and existing.user_id is None:
                    existing.user_id = user_id
                    db.flush()
                db.expunge(existing)
                return existing

            row = UserSession(
                user_id=user_id,
                session_uuid=requested_uuid,
                micro_motives=micro_motives,
                sjt_answers=sjt_answers,
                conjoint_choices=conjoint_choices,
                user_ip=user_ip,
                user_agent=user_agent,
                language_preference=language_preference,
            )
            db.add(row)
            db.flush()
            db.expunge(row)
            return row

    def store_discovery_results(
        self,
        session_id: int,
        recommendations: list[dict[str, Any]],
    ) -> list[DiscoveryResult]:
        """Persist a deterministic set of major results idempotently for a session."""
        validate_discovery_payload(recommendations)
        with self.transaction() as db:
            session = db.get(UserSession, session_id)
            if session is None:
                raise ValueError(f"Unknown session_id: {session_id}")

            by_major = {
                int(row.major_id): row
                for row in db.scalars(
                    select(DiscoveryResult).where(DiscoveryResult.session_id == session_id)
                )
            }

            rows: list[DiscoveryResult] = []
            seen_major_ids: set[int] = set()
            for rank, item in enumerate(recommendations, start=1):
                major_id = int(item["major_id"])
                if major_id in seen_major_ids:
                    raise ValueError(f"duplicate major_id in recommendations: {major_id}")
                seen_major_ids.add(major_id)
                if db.get(Major, major_id) is None:
                    raise ValueError(f"Unknown major_id: {major_id}")
                fit = item.get("individuality_fit", item)
                raw = fit.get("raw_components", {})
                row = by_major.get(major_id)
                if row is None:
                    row = DiscoveryResult(session_id=session_id, major_id=major_id)
                    db.add(row)
                row.m_score = float(raw.get("m_score", fit.get("m_score", 0.0)))
                row.s_score = float(raw.get("s_score", fit.get("s_score", 0.0)))
                row.v_score = float(raw.get("v_score", fit.get("v_score", 0.0)))
                row.total_score = float(fit.get("score", item.get("fit_score", 0.0)))
                row.fit_level = fit.get("level", item.get("fit_level"))
                row.matched_motives = fit.get("matched_motives")
                row.strategy_highlights = fit.get("strategy_highlights")
                row.value_alignment = fit.get("value_alignment")
                row.warnings = fit.get("warnings")
                row.personalized_description = fit.get("personalized_description")
                row.archetype_info = fit.get("archetype")
                row.alternative_paths = fit.get("alternative_paths")
                row.rank = rank
                rows.append(row)

            db.flush()
            for row in rows:
                db.expunge(row)
            return rows

    def store_branch_recommendations(
        self,
        session_id: int,
        branches: list[dict[str, Any]],
    ) -> list[BranchRecommendation]:
        """Persist a deterministic set of branch results idempotently for a session."""
        validate_branch_payload(branches)
        with self.transaction() as db:
            session = db.get(UserSession, session_id)
            if session is None:
                raise ValueError(f"Unknown session_id: {session_id}")

            branch_by_name = {b.name: b for b in db.query(SchoolBranch).all()}
            by_branch = {
                int(row.branch_id): row
                for row in db.scalars(
                    select(BranchRecommendation).where(BranchRecommendation.session_id == session_id)
                )
            }

            rows: list[BranchRecommendation] = []
            seen_branch_ids: set[int] = set()
            for rank, item in enumerate(branches, start=1):
                name = str(item.get("branch_name") or item.get("branch_name_fa") or "").strip()
                branch = branch_by_name.get(name)
                if branch is None:
                    raise ValueError(f"Unknown school branch: {name}")
                if branch.id in seen_branch_ids:
                    raise ValueError(f"duplicate branch in recommendations: {name}")
                seen_branch_ids.add(branch.id)
                components = item.get("avg_components", {})
                row = by_branch.get(int(branch.id))
                if row is None:
                    row = BranchRecommendation(session_id=session_id, branch_id=branch.id)
                    db.add(row)
                row.m_score = float(components.get("m_score", item.get("m_score", 0.0)))
                row.s_score = float(components.get("s_score", item.get("s_score", 0.0)))
                row.v_score = float(components.get("v_score", item.get("v_score", 0.0)))
                row.average_score = float(item.get("average_score", item.get("fit_score", 0.0)))
                row.matched_motives = item.get("matched_motives")
                row.evidence = item.get("evidence")
                row.warning = item.get("warning")
                row.alternative_paths = item.get("alternative_paths")
                row.rank = rank
                rows.append(row)

            db.flush()
            for row in rows:
                db.expunge(row)
            return rows

    def save_result_summary(
        self,
        session_uuid: str,
        user_id: int,
        result_summary: dict[str, Any],
        *,
        max_bytes: int = 100_000,
    ) -> UserSession:
        """Persist the final client summary and mark the owned session complete.

        The endpoint is idempotent: repeating the same save updates the same session
        rather than creating another result/session row.
        """
        if not isinstance(result_summary, dict) or not result_summary:
            raise ValueError("result_summary must be a non-empty object")

        import json
        try:
            encoded = json.dumps(result_summary, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        except (TypeError, ValueError) as exc:
            raise ValueError("result_summary contains non-serializable values") from exc
        if len(encoded) > max_bytes:
            raise ValueError(f"result_summary exceeds {max_bytes} bytes")

        with self.transaction() as db:
            row = db.scalar(select(UserSession).where(UserSession.session_uuid == session_uuid))
            if row is None:
                raise ValueError("Unknown session_id")
            if row.user_id != user_id:
                raise PermissionError("session does not belong to this user")

            major_count = db.query(DiscoveryResult).filter(DiscoveryResult.session_id == row.id).count()
            branch_count = db.query(BranchRecommendation).filter(BranchRecommendation.session_id == row.id).count()
            if major_count == 0 and branch_count == 0:
                raise ValueError("no persisted analysis result exists for this session")

            row.result_summary = result_summary
            row.is_completed = True
            db.flush()
            db.expunge(row)
            return row

    def complete_session(self, session_id: int) -> None:
        with self.transaction() as db:
            session = db.get(UserSession, session_id)
            if session is None:
                raise ValueError(f"Unknown session_id: {session_id}")
            session.is_completed = True

    def save_feedback(
        self,
        session_id: int,
        *,
        satisfaction_score: int | None = None,
        accuracy_rating: int | None = None,
        comments: str | None = None,
        recommended_major_id: int | None = None,
        would_recommend: bool | None = None,
        contact_for_research: bool = False,
        email: str | None = None,
        would_recommend_verbatim: str | None = None,
        motivation_ranking: str | None = None,
        motivation_pay_individuality: str | None = None,
        motivation_pay_career: str | None = None,
        innovation_score: int | None = None,
        admission_usefulness: int | None = None,
        results_fit: int | None = None,
        career_interest: int | None = None,
        payload: str | None = None,
    ) -> UserFeedback:
        if satisfaction_score is not None and not 1 <= satisfaction_score <= 5:
            raise ValueError("satisfaction_score must be 1..5")
        if accuracy_rating is not None and not 1 <= accuracy_rating <= 5:
            raise ValueError("accuracy_rating must be 1..5")
        with self.transaction() as db:
            if db.get(UserSession, session_id) is None:
                raise ValueError(f"Unknown session_id: {session_id}")
            if recommended_major_id is not None and db.get(Major, recommended_major_id) is None:
                raise ValueError(f"Unknown major_id: {recommended_major_id}")
            row = db.query(UserFeedback).filter(UserFeedback.session_id == session_id).one_or_none()
            if row is None:
                row = UserFeedback(session_id=session_id)
                db.add(row)
            row.satisfaction_score = satisfaction_score
            row.accuracy_rating = accuracy_rating
            row.comments = comments
            row.recommended_major_id = recommended_major_id
            row.would_recommend = would_recommend
            row.contact_for_research = contact_for_research
            row.email = email
            # Per-question signals. Only written when supplied, so a caller using
            # the older signature cannot blank values it never knew about.
            for field, value in (
                ("would_recommend_verbatim", would_recommend_verbatim),
                ("motivation_ranking", motivation_ranking),
                ("motivation_pay_individuality", motivation_pay_individuality),
                ("motivation_pay_career", motivation_pay_career),
                ("innovation_score", innovation_score),
                ("admission_usefulness", admission_usefulness),
                ("results_fit", results_fit),
                ("career_interest", career_interest),
                ("payload", payload),
            ):
                if value is not None:
                    setattr(row, field, value)
            db.flush()
            db.expunge(row)
            return row

    def archive_session(self, session_id: int, changed_by: str = "system") -> None:
        with self.transaction() as db:
            session = db.get(UserSession, session_id)
            if session is None:
                raise ValueError(f"Unknown session_id: {session_id}")
            old = {"is_archived": session.is_archived}
            session.is_archived = True
            db.add(
                AuditLog(
                    table_name="user_sessions",
                    record_id=session_id,
                    action="archive",
                    old_values=old,
                    new_values={"is_archived": True},
                    changed_by=changed_by,
                )
            )
