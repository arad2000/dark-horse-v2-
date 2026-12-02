"""Keep the individual answers that reveal user motivation, not just their average.

`user_feedback` was built for a six-question form. The app now ships a
ten-question form whose answers were squeezed into those older columns:

* Q9 (was this approach new and useful?) was written to ``value_fit``.
* Q4 (how useful is admission-chance display?) was written to ``strategy_fit``.
* Q6/Q7/Q8 (need for ranking, willingness to pay for individuality, willingness
  to pay for career guidance) had no column at all — they survived only as text
  inside ``comments``.
* ``would_recommend`` was derived as ``nps >= 7``, so "شاید" (maybe) was stored
  and displayed as "yes".

The consequence is that the numbers reported to an admin describe neither the
question asked nor the person's actual intent. A user who rates the idea 4/5 but
will not pay for anything was indistinguishable from one who would.

This revision adds one column per real signal. Nothing is dropped or rewritten:
every existing row keeps its values, and the old columns stay in place so
nothing that reads them breaks.

Columns
-------
``would_recommend_verbatim``
    The answer exactly as given: ``yes`` / ``maybe`` / ``no``. This is the one
    that matters — "maybe" is a different signal from "yes" and collapsing them
    overstates word of mouth.

``motivation_ranking``
    ``need`` / ``dont_need`` for "do you also need major choice by rank?".

``motivation_pay_individuality``
    Whether they would pay for the individuality-based discovery service.

``motivation_pay_career``
    Whether they would pay for career/market guidance.

``innovation_score``
    Q9 on its own, instead of being folded into ``value_fit``.

``admission_usefulness``
    Q4 on its own, instead of being folded into ``strategy_fit``.

``results_fit``
    Q2 as its own answer. ``accuracy_rating`` remains the historical average and
    is no longer the only place Q2 can be read.

``payload``
    The normalized request body, so a later question can be analysed without
    reconstructing it from text. This is the raw material for understanding
    motivation; the columns above are the query-able projection of it.

Upgrade safety: every DDL statement is guarded, so re-running the revision on a
database that already has the columns is a no-op.

Revision: 0017_feedback_motivation_signals
"""
from alembic import op
import sqlalchemy as sa

revision = "0017_feedback_motivation_signals"
down_revision = "0016_admin_signup_seen"
branch_labels = None
depends_on = None

COLUMNS = (
    ("would_recommend_verbatim", sa.String(length=16)),
    ("motivation_ranking", sa.String(length=16)),
    ("motivation_pay_individuality", sa.String(length=16)),
    ("motivation_pay_career", sa.String(length=16)),
    ("innovation_score", sa.Integer()),
    ("admission_usefulness", sa.Integer()),
    ("results_fit", sa.Integer()),
    ("payload", sa.Text()),
)


def _existing_columns() -> set[str]:
    try:
        return {c["name"] for c in sa.inspect(op.get_bind()).get_columns("user_feedback")}
    except Exception:
        return set()


def upgrade() -> None:
    present = _existing_columns()
    for name, type_ in COLUMNS:
        if name not in present:
            op.add_column("user_feedback", sa.Column(name, type_, nullable=True))

    # Quantifying "maybe" is the whole point of the change: the admin list groups
    # by intent, so make that cheap.
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS idx_feedback_recommend_verbatim "
            "ON user_feedback (would_recommend_verbatim)"
        )
    )


def downgrade() -> None:
    op.execute(sa.text("DROP INDEX IF EXISTS idx_feedback_recommend_verbatim"))
    present = _existing_columns()
    for name, _type in COLUMNS:
        if name in present:
            op.drop_column("user_feedback", name)
