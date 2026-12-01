from __future__ import annotations

import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from billing_api import create_payment_request, handle_payment_callback
from billing_models import Entitlement, Order, Payment, PremiumPlan, User
from models import Base


class BillingApiTests(unittest.TestCase):
    """Exercise Billing API orchestration against the configured staging PostgreSQL DB."""

    @classmethod
    def setUpClass(cls):
        database_url = os.getenv("DATABASE_URL")
        if not database_url:
            raise unittest.SkipTest("DATABASE_URL is required for PostgreSQL billing API tests")
        cls.engine = create_engine(database_url, future=True)
        cls.SessionLocal = sessionmaker(bind=cls.engine, autoflush=False, expire_on_commit=False, future=True)

    def setUp(self):
        # CI provisions a disposable PostgreSQL instance and applies Alembic first.
        # Reset ORM-managed tables between tests for deterministic isolation.
        Base.metadata.drop_all(self.engine)
        Base.metadata.create_all(self.engine)
        with self.SessionLocal() as db:
            db.add_all([
                User(public_id="u-1", name="Test", phone="09000000000"),
                PremiumPlan(
                    code="free_1_test",
                    name_fa="رایگان — ۱ تست",
                    plan_type="credits",
                    duration_days=None,
                    credits_granted=1,
                    price_minor=0,
                    currency="IRR",
                    is_active=True,
                    features={"tests": 1, "non_expiring": True},
                ),
                PremiumPlan(
                    code="pack_3_tests",
                    name_fa="بسته ۳ تست",
                    plan_type="credits",
                    duration_days=None,
                    credits_granted=3,
                    price_minor=2_490_000,
                    currency="IRR",
                    is_active=True,
                    features={"tests": 3, "non_expiring": True},
                ),
            ])
            db.commit()

    def test_mock_end_to_end_grants_exactly_three(self):
        with self.SessionLocal() as db:
            created = create_payment_request(
                db,
                user_id=1,
                callback_url="https://example.test/api/v1/billing/callback",
                provider_name="mock",
            )
            db.commit()
            self.assertEqual(created["amount_rial"], 2_490_000)
            result = handle_payment_callback(
                db,
                order_public_id=created["order_id"],
                authority=created["authority"],
                status="OK",
                provider_name="mock",
                event_key="mock:evt:1",
                raw_callback={"Status": "OK", "Authority": created["authority"]},
            )
            db.commit()
            self.assertTrue(result["verified"])
            self.assertEqual(result["credits_added"], 3)
            self.assertEqual(result["credits_remaining"], 3)
            self.assertEqual(db.query(Entitlement).filter(Entitlement.order_id.isnot(None)).count(), 1)

    def test_cancelled_callback_never_verifies_or_grants(self):
        with self.SessionLocal() as db:
            created = create_payment_request(
                db,
                user_id=1,
                callback_url="https://example.test/api/v1/billing/callback",
                provider_name="mock",
            )
            db.commit()
            result = handle_payment_callback(
                db,
                order_public_id=created["order_id"],
                authority=created["authority"],
                status="NOK",
                provider_name="mock",
                event_key="mock:evt:cancelled",
            )
            db.commit()
            self.assertFalse(result["verified"])
            self.assertEqual(result["credits_added"], 0)
            self.assertEqual(db.query(Entitlement).count(), 0)

    def test_concurrent_success_and_non_ok_callbacks_leave_one_paid_entitlement(self):
        with self.SessionLocal() as db:
            created = create_payment_request(
                db,
                user_id=1,
                callback_url="https://example.test/api/v1/billing/callback",
                provider_name="mock",
            )
            db.commit()

        start_together = Barrier(2)

        def deliver_callback(callback_status: str, event_key: str) -> dict:
            with self.SessionLocal() as db:
                start_together.wait(timeout=10)
                result = handle_payment_callback(
                    db,
                    order_public_id=created["order_id"],
                    authority=created["authority"],
                    status=callback_status,
                    provider_name="mock",
                    event_key=event_key,
                    raw_callback={"Status": callback_status, "Authority": created["authority"]},
                )
                db.commit()
                return result

        with ThreadPoolExecutor(max_workers=2) as executor:
            success = executor.submit(
                deliver_callback,
                "OK",
                "mock:evt:concurrent-success",
            )
            failure = executor.submit(
                deliver_callback,
                "NOK",
                "mock:evt:concurrent-failure",
            )
            success.result(timeout=30)
            failure.result(timeout=30)

        # A late failure callback after the paid transaction is committed
        # must also remain a no-op and report the existing paid entitlement.
        with self.SessionLocal() as db:
            late_failure = handle_payment_callback(
                db,
                order_public_id=created["order_id"],
                authority=created["authority"],
                status="NOK",
                provider_name="mock",
                event_key="mock:evt:late-failure",
            )
            db.commit()
            self.assertTrue(late_failure["verified"])
            self.assertEqual(late_failure["status"], "paid")

        with self.SessionLocal() as db:
            order = db.query(Order).filter(Order.public_id == created["order_id"]).one()
            payment = db.query(Payment).filter(Payment.order_id == order.id).one()
            entitlements = db.query(Entitlement).filter(Entitlement.order_id == order.id).all()

            self.assertEqual(order.status, "paid")
            self.assertEqual(payment.status, "verified")
            self.assertEqual(len(entitlements), 1)
            self.assertEqual(entitlements[0].credits_granted, 3)

    def test_invalid_callback_url_is_rejected(self):
        with self.SessionLocal() as db:
            with self.assertRaises(ValueError):
                create_payment_request(db, user_id=1, callback_url="not-a-url", provider_name="mock")

    def test_provider_is_selected_server_side(self):
        with self.SessionLocal() as db:
            with self.assertRaises(ValueError):
                create_payment_request(
                    db,
                    user_id=1,
                    callback_url="https://example.test/callback",
                    provider_name="client-supplied-unknown",
                )

if __name__ == "__main__":
    unittest.main(verbosity=2)
