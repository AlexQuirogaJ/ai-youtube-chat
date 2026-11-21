"""Store the optional YouTube publication date."""

from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("sources", sa.Column("published_on", sa.Date(), nullable=True))


def downgrade():
    op.drop_column("sources", "published_on")
