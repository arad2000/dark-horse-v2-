"""Static integrity check for the PostgreSQL Hybrid schema."""
from __future__ import annotations
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from models import Base  # noqa: E402
import billing_models  # noqa: F401,E402

EXPECTED_TABLES = {
    "micro_motives", "value_poles", "trait_options", "majors", "school_branches",
    "major_micro_motives", "branch_micro_motives", "user_sessions", "discovery_results",
    "branch_recommendations", "user_feedback", "audit_logs", "users", "auth_sessions",
    "phone_verifications", "premium_plans", "orders", "payments", "entitlements",
    "payment_events", "admin_audit_logs", "journey_credit_consumptions",
    # referral attribution + commission (migrations 0012-0015)
    "referral_codes", "referral_marketers", "referral_signups", "referral_commissions",
    # admin signup alarm bookmark (migration 0016). Holds one watermark row per
    # admin; no phone, name or password hash is stored here.
    "admin_signup_seen",
}
EXPECTED_COLUMNS = {
    "micro_motives": {"id", "code", "description_fa", "category", "intensity_level"},
    "value_poles": {"id", "pole_code", "question_num", "option_letter", "description_fa", "opposite_pole_id"},
    "trait_options": {"id", "question_code", "option_index", "traits", "description_fa"},
    "majors": {"id", "name", "group", "strategy_weights", "value_weights", "archetype"},
    "school_branches": {"id", "name", "group", "strategy_weights", "value_weights"},
    "user_sessions": {"id", "session_uuid", "micro_motives", "sjt_answers", "conjoint_choices", "user_id", "result_summary"},
    "discovery_results": {"id", "session_id", "major_id", "m_score", "s_score", "v_score", "total_score"},
    "branch_recommendations": {"id", "session_id", "branch_id", "m_score", "s_score", "v_score", "average_score"},
    "user_feedback": {"id", "session_id", "satisfaction_score", "accuracy_rating"},
    "audit_logs": {"id", "table_name", "record_id", "action", "old_values", "new_values"},
    "users": {"id", "public_id", "name", "phone", "password_hash", "role", "status"},
    "auth_sessions": {"id", "user_id", "token_hash", "expires_at", "revoked_at"},
    "phone_verifications": {"id", "challenge_id", "phone", "purpose", "name", "password_hash", "code_hash", "attempts", "expires_at", "verified_at"},
    "premium_plans": {"id", "code", "name_fa", "plan_type", "duration_days", "credits_granted", "price_minor", "currency", "is_active", "features"},
    "orders": {"id", "public_id", "user_id", "plan_id", "amount_minor", "currency", "status"},
    "payments": {"id", "order_id", "provider", "provider_request_id", "provider_authority", "provider_transaction_id", "amount_minor", "currency", "status"},
    "entitlements": {"id", "user_id", "plan_id", "source", "credits_granted", "credits_remaining", "starts_at", "expires_at", "status", "order_id"},
    "payment_events": {"id", "payment_id", "event_type", "event_key", "payload"},
    "admin_audit_logs": {"id", "admin_user_id", "action", "target_type", "target_id", "metadata", "ip_address"},
    "journey_credit_consumptions": {"id", "user_id", "session_uuid", "entitlement_id", "created_at"},
    # referral attribution: the buyer's code is captured on the order and the
    # commission is frozen per order so a later rate change cannot rewrite history.
    "referral_codes": {"id", "code", "marketer_id", "is_active"},
    "referral_marketers": {"id", "user_id", "name", "commission_bps", "is_active"},
    "referral_signups": {"id", "code", "marketer_id", "user_id", "created_at"},
    "referral_commissions": {"id", "order_id", "marketer_id", "commission_bps",
                             "commission_amount_minor", "status", "settled_at"},
}

def main() -> int:
    actual_tables = set(Base.metadata.tables)
    missing_tables = EXPECTED_TABLES - actual_tables
    unexpected_tables = actual_tables - EXPECTED_TABLES
    failures: list[str] = []
    if missing_tables: failures.append(f"missing tables: {sorted(missing_tables)}")
    if unexpected_tables: failures.append(f"unexpected tables: {sorted(unexpected_tables)}")
    for table_name, expected_columns in EXPECTED_COLUMNS.items():
        if table_name not in Base.metadata.tables: continue
        actual_columns = set(Base.metadata.tables[table_name].columns.keys())
        missing_columns = expected_columns - actual_columns
        if missing_columns: failures.append(f"{table_name}: missing columns {sorted(missing_columns)}")
    if failures:
        print("HYBRID SCHEMA CHECK: FAIL")
        for failure in failures: print(" -", failure)
        return 1
    print("HYBRID SCHEMA CHECK: PASS")
    print(f"Tables: {len(actual_tables)}")
    print("PostgreSQL runtime cutover: OFF (this script does not enable it)")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
