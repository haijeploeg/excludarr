"""What is needed to add a removed title to Radarr or Sonarr again."""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("history", sa.Column("restore", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("history", "restore")
