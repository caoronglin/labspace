"""submission review source

Revision ID: 3b1c9e7d4a20
Revises: 2d7f4d463fb7
Create Date: 2026-11-07 10:00:00.000000
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "3b1c9e7d4a20"
down_revision: str | None = "2d7f4d463fb7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "submission_reviews",
        sa.Column("source", sa.String(length=16), nullable=False, server_default="manual"),
    )
    op.alter_column("submission_reviews", "reviewer_id", existing_type=sa.UUID(), nullable=True)


def downgrade() -> None:
    op.alter_column("submission_reviews", "reviewer_id", existing_type=sa.UUID(), nullable=False)
    op.drop_column("submission_reviews", "source")