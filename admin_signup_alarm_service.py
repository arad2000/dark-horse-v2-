"""Signup alarm for the admin profile.

A one-line notice: "N registrations since you last looked", with the names.
It is deliberately the narrowest possible thing:

* No personal data in the response beyond ``name``. Phone, password hash and
  the password column are never selected, never serialised, never logged.
* Read only when the admin profile is opened. There is no polling loop, no
  timer, no background refresh, and no scheduler here.
* The marker is a server-side watermark, not ``localStorage``. Clearing the
  browser cache, or signing in on another phone, cannot resurrect an
  acknowledged alarm.
* Acknowledgement is monotonic: «دیدم» only ever moves the watermark forward,
  and it moves to the newest registration the admin was actually shown. A
  registration that arrives while the profile is open is therefore still
  counted on the next open instead of being silently swallowed.

This module does not touch scoring, the engine, the question bank, payments or
quota. It counts rows in ``users`` and stores one integer per admin.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from admin_service import require_admin
from billing_models import AdminSignupSeen, User

# How many names the one-line notice will carry. The count is never truncated;
# only the name list is capped so the line stays one line on a phone screen.
MAX_NAMES = 20


def _watermark(db: Session, admin: User) -> AdminSignupSeen:
    """The admin's marker row.

    Created on first use with the watermark already at the current ceiling.
    "Registrations since you last looked" has no earlier point to measure from
    on the very first look, and starting at 0 would alarm with the entire
    existing user base — every account that ever signed up. Starting at the
    ceiling means the first profile open shows what it should: nothing new.
    """
    row = db.scalar(select(AdminSignupSeen).where(AdminSignupSeen.admin_user_id == admin.id))
    if row is None:
        ceiling = int(db.scalar(select(func.max(User.id))) or 0)
        row = AdminSignupSeen(admin_user_id=admin.id, last_seen_user_id=ceiling)
        db.add(row)
        db.flush()
    return row


def _is_signup_clause():
    """A registration is an ordinary account.

    Staff accounts (admin/support) are provisioned, not signed up, and counting
    them would make a new admin account look like a new user.
    """
    return User.role == "user"


def _names_after(db: Session, after_user_id: int) -> tuple[list[dict], int | None]:
    """Names of registrations newer than the watermark, newest first.

    Only ``id`` and ``name`` are selected. Nothing else leaves the database.

    Also returns the newest id among *all* registrations after the watermark
    (not just the ones whose names fit in the cap), so «دیدم» can acknowledge
    exactly what the admin was shown.
    """
    rows = db.execute(
        select(User.id, User.name)
        .where(User.id > after_user_id, _is_signup_clause())
        .order_by(User.id.desc())
        .limit(MAX_NAMES)
    ).all()
    newest = int(
        db.scalar(select(func.max(User.id)).where(User.id > after_user_id, _is_signup_clause())) or 0
    ) or None
    return [{"name": name} for _id, name in rows], newest


def signup_alarm(db: Session, admin: User) -> dict:
    """Current state of the one-line notice. Read-only apart from first-run row.

    Returns ``count=0`` for non-admins is wrong — the router already rejects
    them with 403. This function assumes the caller is authorized.
    """
    require_admin(admin)
    row = _watermark(db, admin)
    after = int(row.last_seen_user_id or 0)
    count = int(
        db.scalar(select(func.count(User.id)).where(User.id > after, _is_signup_clause())) or 0
    )
    names, newest = _names_after(db, after) if count else ([], None)
    return {
        "count": count,
        "names": names,
        "names_truncated": count > len(names),
        "newest_user_id": newest,
        "last_seen_user_id": after,
        "seen_at": row.seen_at.isoformat() if row.seen_at else None,
    }


def acknowledge_signup_alarm(db: Session, admin: User, *, up_to_user_id: int | None = None) -> dict:
    """Raise the watermark with «دیدم».

    ``up_to_user_id`` is the newest id the client was actually shown, so the
    acknowledgement matches what the admin saw. It is clamped:

    * never backwards — an old or replayed value cannot lower the marker;
    * never past the current maximum id — a client cannot pre-acknowledge
      registrations that do not exist yet, which would hide future signups.

    Returns the resulting state, which after a successful acknowledge has
    ``count == 0``.
    """
    require_admin(admin)
    row = _watermark(db, admin)
    current = int(row.last_seen_user_id or 0)

    ceiling = int(db.scalar(select(func.max(User.id)).where(_is_signup_clause())) or 0)
    target = ceiling if up_to_user_id is None else int(up_to_user_id)
    target = min(target, ceiling)
    if target < current:
        target = current

    if target > current:
        row.last_seen_user_id = target
        row.seen_at = datetime.now(timezone.utc)
        db.flush()

    return signup_alarm(db, admin)
