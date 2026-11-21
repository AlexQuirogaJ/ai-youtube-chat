"""Store web answers apart from subtitle-grounded answers."""

from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("turns", sa.Column("web_answer", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("turns", "web_answer")
