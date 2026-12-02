"""Index references to shared subtitle sources."""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index("ix_chats_source_id", "chats", ["source_id"])
    op.create_index("ix_turns_source_id", "turns", ["source_id"])


def downgrade():
    op.drop_index("ix_turns_source_id", table_name="turns")
    op.drop_index("ix_chats_source_id", table_name="chats")
