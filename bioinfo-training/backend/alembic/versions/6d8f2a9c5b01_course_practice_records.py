"""Add private formative-study snapshots without changing existing records.

Revision ID: 6d8f2a9c5b01
Revises: 3b1c9e7d4a20
"""
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from alembic import op

revision = "6d8f2a9c5b01"
down_revision = "3b1c9e7d4a20"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "course_practice_records",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("module_id", sa.UUID(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("content_key", sa.String(80), nullable=False),
        sa.Column("state", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["module_id"], ["course_modules.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "module_id"),
    )


def downgrade():
    # Back up practice snapshots before a production downgrade.
    op.drop_table("course_practice_records")
