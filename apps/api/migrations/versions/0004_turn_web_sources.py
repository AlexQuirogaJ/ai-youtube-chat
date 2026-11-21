"""Store the web sources returned for each chat turn."""

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("turns", sa.Column("web_sources", sa.JSON(), server_default=sa.text("'[]'"), nullable=False))


def downgrade():
    op.drop_column("turns", "web_sources")
