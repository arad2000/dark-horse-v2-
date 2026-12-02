"""Where each admin has read the signup list up to.

The signup alarm is a watermark, not a cache. It lives in the database so that
it survives a browser cache clear, applies to every device the admin signs in
from, and cannot be forged from the client. A `localStorage` bookmark would be
none of those things.

This revision adds one table and touches nothing else:

* ``admin_signup_seen.admin_user_id`` — the admin's own id, unique, so each
  admin keeps an independent watermark.
* ``admin_signup_seen.last_seen_user_id`` — the highest ``users.id`` the admin
  has acknowledged with «دیدم». ``users.id`` is monotonic, so counting
  ``users.id > last_seen_user_id`` is exactly "registrations since the marker".

No personal data is stored: no phone, no name, no password hash. The table
records only which admin read up to which id.

Upgrade safety: the DDL is guarded on current inspector state, so re-running
the revision on a database that already has the table is a no-op.

Revision: 0016_admin_signup_seen
"""
from alembic import op
import sqlalchemy as sa

revision = "0016_admin_signup_seen"
down_revision = "0015_self_service_codes"
branch_labels = None
depends_on = None


def _tables():
    try:
        return set(sa.inspect(op.get_bind()).get_table_names())
    except Exception:
        return set()


def upgrade() -> None:
    if "admin_signup_seen" not in _tables():
        op.create_table(
            "admin_signup_seen",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column(
                "admin_user_id",
                sa.BigInteger(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("last_seen_user_id", sa.BigInteger(), nullable=False, server_default="0"),
            sa.Column("seen_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )

    # One watermark per admin. IF NOT EXISTS keeps the revision re-runnable.
    op.execute(
        sa.text(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_signup_seen_admin
            ON admin_signup_seen (admin_user_id)
            """
        )
    )


def downgrade() -> None:
    op.execute(sa.text("DROP INDEX IF EXISTS idx_admin_signup_seen_admin"))
    if "admin_signup_seen" in _tables():
        op.drop_table("admin_signup_seen")
