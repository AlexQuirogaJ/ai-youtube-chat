"""Store the optional YouTube video description on each source."""

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("sources", sa.Column("video_description", sa.String(5000), nullable=True))


def downgrade():
    op.drop_column("sources", "video_description")
