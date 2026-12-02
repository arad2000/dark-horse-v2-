"""Contract tests for the admin-only signup alarm.

What is locked here, one test per requirement:

1. the bookmark lives in the database, not ``localStorage``;
2. the notice carries a count and names — and never phone, password or hash;
3. after «دیدم» the line is gone and a refresh does not bring it back;
4. the alarm is read when the profile renders, with no timer anywhere;
5. nothing in this feature touches engine, weights, questions, payment, quota.

Runs on in-memory SQLite with ``TestClient``, mirroring
``test_password_reset_http_e2e.py``. BigInteger ids need switching to Integer
for SQLite to autoincrement them.
"""
from __future__ import annotations

import re
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import Integer, create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import admin_signup_alarm_service
from billing_models import AdminSignupSeen, AuthSession, User
from database import get_db
from main_v2 import app
from models import Base

ROOT = Path(__file__).resolve().parent
PROFILE_JS = ROOT / "docs" / "profile_ux_v1.js"


class SignupAlarmHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig = {
            "auth_session_id": AuthSession.__table__.c.id.type,
            "user_id": User.__table__.c.id.type,
            "seen_id": AdminSignupSeen.__table__.c.id.type,
        }
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        AuthSession.__table__.c.id.type = Integer()
        User.__table__.c.id.type = Integer()
        AdminSignupSeen.__table__.c.id.type = Integer()
        Base.metadata.create_all(
            cls.engine,
            tables=[User.__table__, AuthSession.__table__, AdminSignupSeen.__table__],
        )
        cls.Session = sessionmaker(bind=cls.engine, autoflush=False, expire_on_commit=False)

        def override_get_db():
            db = cls.Session()
            try:
                yield db
            finally:
                db.close()

        cls._old_overrides = dict(app.dependency_overrides)
        app.dependency_overrides[get_db] = override_get_db
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides = cls._old_overrides
        AuthSession.__table__.c.id.type = cls._orig["auth_session_id"]
        User.__table__.c.id.type = cls._orig["user_id"]
        AdminSignupSeen.__table__.c.id.type = cls._orig["seen_id"]

    def setUp(self):
        Base.metadata.drop_all(self.engine, tables=[AdminSignupSeen.__table__, AuthSession.__table__, User.__table__])
        Base.metadata.create_all(self.engine, tables=[User.__table__, AuthSession.__table__, AdminSignupSeen.__table__])
        self.admin = self._make_user(name="Admin", phone="09000000001", role="admin")
        self.admin_token = self._make_session(self.admin)
        self.support = self._make_user(name="Support", phone="09000000002", role="support")
        self.support_token = self._make_session(self.support)
        # Realistic baseline: both have opened the profile before, so their
        # watermarks already exist. First-ever open is covered separately.
        self._alarm(self.admin_token)
        self._alarm(self.support_token)

    # -- helpers ---------------------------------------------------------
    def _make_user(self, *, name, phone, role, password_hash="pbkdf2_sha256$secret-hash"):
        with self.Session() as db:
            user = User(public_id="u-" + phone, name=name, phone=phone,
                        password_hash=password_hash, role=role, status="active")
            db.add(user)
            db.commit()
            db.refresh(user)
            return user

    def _make_session(self, user):
        from auth_service import issue_session
        with self.Session() as db:
            db_user = db.get(User, user.id)
            token, _session = issue_session(db, db_user)
            db.commit()
            return token

    def _auth(self, token):
        return {"Authorization": "Bearer " + token}

    def _register(self, name, phone):
        """An ordinary registration. setUp's admin/support are staff, not signups."""
        return self._make_user(name=name, phone=phone, role="user")

    def _alarm(self, token=None):
        return self.client.get("/api/v1/admin/signups/alarm",
                               headers=self._auth(token or self.admin_token))

    def _ack(self, payload=None, token=None):
        return self.client.post("/api/v1/admin/signups/alarm/ack",
                                json=payload, headers=self._auth(token or self.admin_token))

    # -- 1. bookmark lives in the database -------------------------------
    def test_bookmark_is_stored_server_side_not_in_browser_storage(self):
        self._register("New One", "09000000010")
        self.assertEqual(self._alarm().json()["count"], 1)
        self._ack()

        # The watermark is a real row in the database.
        with self.Session() as db:
            row = db.query(AdminSignupSeen).filter_by(admin_user_id=self.admin.id).one()
            self.assertGreater(row.last_seen_user_id, 0)
            self.assertIsNotNone(row.seen_at)
            stored_before = row.last_seen_user_id

        # A brand-new client with empty browser storage still sees it as read.
        fresh = TestClient(app)
        again = fresh.get("/api/v1/admin/signups/alarm", headers=self._auth(self.admin_token))
        self.assertEqual(again.json()["count"], 0)
        with self.Session() as db:
            row = db.query(AdminSignupSeen).filter_by(admin_user_id=self.admin.id).one()
            self.assertEqual(row.last_seen_user_id, stored_before)

        source = PROFILE_JS.read_text(encoding="utf-8")
        block = self._alarm_feature_block(source)
        # Strip comments: the block explains in prose why it does NOT use it.
        code = re.sub(r"/\*[\s\S]*?\*/", "", block)
        code = re.sub(r"(^|\s)//[^\n]*", " ", code)
        self.assertIsNone(
            re.search(r"\b(local|session)Storage\s*\.", code),
            "the signup alarm must not keep its bookmark in browser storage")

    def test_each_admin_has_an_independent_watermark(self):
        self._register("Shared Signup", "09000000011")
        self._ack(token=self.admin_token)

        self.assertEqual(self._alarm(self.admin_token).json()["count"], 0)
        self.assertEqual(self._alarm(self.support_token).json()["count"], 1,
                         "acknowledging must not clear the alarm for another admin")

    # -- 2. one line: count and names, no phone / password / hash --------
    def test_payload_is_count_and_names_only(self):
        self._register("Sara Ahmadi", "09000000012")
        self._register("Reza Karimi", "09000000013")

        body = self._alarm().json()
        self.assertEqual(body["count"], 2)
        self.assertEqual([n["name"] for n in body["names"]], ["Reza Karimi", "Sara Ahmadi"])

        allowed = {"count", "names", "names_truncated", "newest_user_id",
                   "last_seen_user_id", "seen_at"}
        self.assertEqual(set(body), allowed)
        for entry in body["names"]:
            self.assertEqual(set(entry), {"name"}, "names must carry nothing but the name")

        raw = self.client.get("/api/v1/admin/signups/alarm",
                              headers=self._auth(self.admin_token)).text
        for forbidden in ("09000000012", "09000000013", "pbkdf2", "password", "hash"):
            self.assertNotIn(forbidden, raw)

    def test_ack_response_also_carries_no_personal_data(self):
        self._register("Leak Check", "09000000014")
        raw = self._ack().text
        for forbidden in ("09000000014", "pbkdf2", "password", "hash"):
            self.assertNotIn(forbidden, raw)

    def test_first_open_does_not_alarm_with_the_whole_user_base(self):
        """A brand-new admin must not be alarmed by every account ever created."""
        self._register("Old Timer 1", "09000000030")
        self._register("Old Timer 2", "09000000031")

        newcomer = self._make_user(name="New Admin", phone="09000000032", role="admin")
        token = self._make_session(newcomer)
        first = self._alarm(token).json()

        self.assertEqual(first["count"], 0,
                         "first open has no earlier point to measure from")
        self.assertEqual(first["names"], [])

        self._register("Actually New", "09000000033")
        self.assertEqual(self._alarm(token).json()["count"], 1)

    def test_staff_accounts_are_not_counted_as_signups(self):
        self._register("Real Signup", "09000000034")
        self._make_user(name="Another Admin", phone="09000000035", role="admin")
        self._make_user(name="Another Support", phone="09000000036", role="support")
        self.assertEqual(self._alarm().json()["count"], 1)

    def test_the_number_equals_the_number_of_new_registrations(self):
        """The number must read literally: 1 = one person, 2 = two people."""
        for batch in (1, 2, 3):
            names = ["Batch %d-%d" % (batch, i) for i in range(batch)]
            for i, name in enumerate(names):
                self._register(name, "0901%02d%03d" % (batch, i))
            body = self._alarm().json()
            self.assertEqual(body["count"], batch,
                             "count must equal the number of new registrations")
            self.assertEqual(sorted(n["name"] for n in body["names"]), sorted(names))
            self._ack()
            self.assertEqual(self._alarm().json()["count"], 0)

    # -- 3. after confirm the line is gone and stays gone ----------------
    def test_confirm_clears_and_refresh_does_not_bring_it_back(self):
        self._register("First", "09000000015")
        self.assertEqual(self._alarm().json()["count"], 1)

        acked = self._ack()
        self.assertEqual(acked.status_code, 200)
        self.assertEqual(acked.json()["count"], 0)
        self.assertEqual(acked.json()["names"], [])

        for _ in range(3):
            self.assertEqual(self._alarm().json()["count"], 0,
                             "refreshing the profile must not resurrect the alarm")

    def test_acknowledge_is_idempotent_and_never_moves_backwards(self):
        self._register("A", "09000000016")
        self._register("B", "09000000017")
        first = self._ack().json()
        watermark = first["last_seen_user_id"]

        repeated = self._ack().json()
        self.assertEqual(repeated["count"], 0)
        self.assertEqual(repeated["last_seen_user_id"], watermark)

        replayed = self._ack({"up_to_user_id": 1}).json()
        self.assertEqual(replayed["last_seen_user_id"], watermark,
                         "an old or replayed ack must not lower the marker")

    def test_registration_during_the_read_is_not_swallowed(self):
        self._register("Before", "09000000018")
        shown = self._alarm().json()
        self.assertEqual(shown["count"], 1)

        # A registration lands while the admin is looking at the profile.
        self._register("During", "09000000019")

        # «دیدم» acknowledges only what was shown.
        self._ack({"up_to_user_id": shown["newest_user_id"]})
        self.assertEqual(self._alarm().json()["count"], 1,
                         "the registration that arrived mid-read must still be counted")

    def test_client_cannot_pre_acknowledge_future_signups(self):
        self._register("Existing", "09000000020")
        self._ack({"up_to_user_id": 10 ** 12})
        self._register("Future", "09000000021")
        self.assertEqual(self._alarm().json()["count"], 1,
                         "a client must not be able to hide signups that do not exist yet")

    # -- authorization ---------------------------------------------------
    def test_ordinary_user_never_sees_an_alarm(self):
        self._register("Ordinary", "09000000022")
        ordinary_token = self._make_session(self._steal_ordinary())
        self.assertEqual(self._alarm(ordinary_token).status_code, 403)
        self.assertEqual(self._ack(token=ordinary_token).status_code, 403)
        self.assertEqual(self.client.get("/api/v1/admin/signups/alarm").status_code, 401)

    def _steal_ordinary(self):
        with self.Session() as db:
            return db.query(User).filter_by(phone="09000000022").one()

    # -- 4. read on profile open, never on a timer -----------------------
    def test_profile_reads_alarm_once_per_render_without_polling(self):
        source = PROFILE_JS.read_text(encoding="utf-8")
        block = self._alarm_feature_block(source)

        self.assertIn("/api/v1/admin/signups/alarm", block)
        self.assertIn("/ack", block)
        self.assertIn("دیدم", block)
        # The number is the number of registrations: "۲ نفر ثبت‌نام کرده".
        self.assertIn("' نفر ثبت‌نام کرده'", block)

        for banned in ("setInterval", "setTimeout", "requestAnimationFrame(",
                       "MutationObserver", "visibilitychange", "focus"):
            self.assertNotIn(banned, block,
                             f"the signup alarm must not poll or re-read ({banned})")

        # It is read once per profile render, before the admin stats.
        self.assertIn("loadSignupAlarm(shell)", source)
        self.assertIn("loadAdminStats(admin)", source)
        self.assertLess(source.index("loadSignupAlarm(shell)"),
                        source.index("loadAdminStats(admin)"),
                        "the alarm must load before the slower stats request")

    def test_alarm_sits_above_the_header_so_it_is_seen_before_scrolling(self):
        source = PROFILE_JS.read_text(encoding="utf-8")
        # The box is inserted as the first child of the profile shell, before head.
        self.assertIn("if (shell && shell.firstChild) shell.insertBefore(box, shell.firstChild);", source)
        self.assertIn("if (admin) ensureSignupAlarmBox(shell);", source)
        self.assertLess(source.index("if (admin) ensureSignupAlarmBox(shell);"),
                        source.index("shell.appendChild(head);"),
                        "the alarm box must be inserted before the profile header")

    def test_alarm_is_admin_only_in_the_client(self):
        source = PROFILE_JS.read_text(encoding="utf-8")
        # The panel, and therefore the alarm, is only built for admins.
        self.assertIn("if (isAdmin(user)) admin = makeAdminPanel();", source)
        self.assertIn("if (admin) {", source)
        # The alarm request is guarded by the same admin-only branch.
        self.assertIn("loadSignupAlarm(shell);", source)
        self.assertIn("if (admin) ensureSignupAlarmBox(shell);", source)

    # -- 5. out of scope stays out of scope ------------------------------
    def test_feature_does_not_touch_engine_scoring_payment_or_quota(self):
        """Strip prose first: this test is about code, not about the docstring."""
        raw = (ROOT / "admin_signup_alarm_service.py").read_text(encoding="utf-8")
        code = re.sub(r'"""[\s\S]*?"""', "", raw)       # drop docstrings
        code = re.sub(r"#[^\n]*", "", code)              # drop comments
        code = code.lower()

        for banned in ("total_score", "s_score", "v_score", "m_score",
                       "strategy_weights", "value_weights", "dark_horse_engine",
                       "quota", "entitlement", "order", "payment", "price"):
            # exact token only, so order_by / quota_* do not trip a false positive
            self.assertIsNone(
                re.search(r"(?<![a-z_])" + re.escape(banned) + r"(?![a-z_])", code),
                f"signup alarm must not reach into {banned}")

        # And the module's whole import surface stays inside the admin/users area.
        imports = re.findall(r"^(?:from|import)\s+([\w\.]+)", code, re.MULTILINE)
        self.assertEqual(
            sorted(set(imports)),
            sorted({"__future__", "datetime", "sqlalchemy", "sqlalchemy.orm",
                    "admin_service", "billing_models"}),
            "unexpected import in the signup alarm module",
        )

    # -- helpers ---------------------------------------------------------
    @staticmethod
    def _alarm_feature_block(source: str) -> str:
        start = source.find("// SIGNUP ALARM")
        end = source.find("// END SIGNUP ALARM")
        if start == -1 or end == -1:
            return ""
        return source[start:end]


if __name__ == "__main__":
    unittest.main(verbosity=2)
