"""Store optional YouTube channel metadata alongside each video source."""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("sources", sa.Column("channel_name", sa.String(500), nullable=True))
    op.add_column("sources", sa.Column("channel_description", sa.String(1000), nullable=True))


def downgrade():
    op.drop_column("sources", "channel_description")
    op.drop_column("sources", "channel_name")
