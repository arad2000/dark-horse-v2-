"""Keep Q5 ("do you want to see the career future?") as its own answer.

``value_fit`` cannot stand in for Q5. The column is shared: the in-app form writes
``q5`` into it, but the older bridge writes ``q10`` (innovation) there when
``q5`` is absent, and an even earlier normaliser did the same. Any row where that
fallback fired carries an innovation rating under a column that reads like a
value-fit answer.

So Q5 gets its own column, and it is populated **only** from a real Q5 answer.
No existing value is copied into it: deriving Q5 from ``value_fit`` would invent
an answer for every such row. Those rows stay NULL and read as an em dash, which
is the honest state.

Upgrade safety: the DDL is guarded, so re-running this revision is a no-op.

Revision: 0018_feedback_career_interest
"""
from alembic import op
import sqlalchemy as sa

revision = "0018_feedback_career_interest"
down_revision = "0017_feedback_motivation_signals"
branch_labels = None
depends_on = None

COLUMN = "career_interest"


def _existing_columns() -> set[str]:
    try:
        return {c["name"] for c in sa.inspect(op.get_bind()).get_columns("user_feedback")}
    except Exception:
        return set()


def upgrade() -> None:
    if COLUMN not in _existing_columns():
        op.add_column("user_feedback", sa.Column(COLUMN, sa.Integer(), nullable=True))


def downgrade() -> None:
    if COLUMN in _existing_columns():
        op.drop_column("user_feedback", COLUMN)
