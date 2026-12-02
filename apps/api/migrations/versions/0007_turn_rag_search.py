"""Store the RAG query and the IDs of subtitles selected for generation."""

from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("turns", sa.Column("rag_search", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("turns", "rag_search")
