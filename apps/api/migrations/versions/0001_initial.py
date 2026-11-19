"""Create accounts, sessions, chats and generation tables."""

from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('accounts',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('google_sub', sa.String(length=255), nullable=False),
    sa.Column('display_name', sa.String(length=255), nullable=True),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('google_sub')
    )
    op.create_table('daily_quotas',
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('scope', sa.String(length=36), nullable=False),
    sa.Column('used', sa.Integer(), nullable=False),
    sa.CheckConstraint('used >= 0'),
    sa.PrimaryKeyConstraint('day', 'scope')
    )
    op.create_table('extraction_leases',
    sa.Column('slot', sa.Integer(), autoincrement=False, nullable=False),
    sa.Column('token', sa.Uuid(), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('slot')
    )
    op.create_table('login_attempts',
    sa.Column('token_hash', sa.String(length=64), nullable=False),
    sa.Column('nonce', sa.String(length=64), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('token_hash')
    )
    op.create_index(op.f('ix_login_attempts_expires_at'), 'login_attempts', ['expires_at'], unique=False)
    op.create_table('sources',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('video_id', sa.String(length=11), nullable=False),
    sa.Column('version', sa.String(length=64), nullable=False),
    sa.Column('language', sa.String(length=50), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('title', sa.String(length=500), nullable=False),
    sa.Column('duration', sa.Double(), nullable=False),
    sa.Column('segments', sa.JSON(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('video_id', 'version')
    )
    op.create_table('chats',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('account_id', sa.Uuid(), nullable=False),
    sa.Column('source_id', sa.Uuid(), nullable=False),
    sa.Column('range_start', sa.Double(), nullable=False),
    sa.Column('range_end', sa.Double(), nullable=False),
    sa.Column('context_version', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint('range_start >= 0 AND range_end > range_start'),
    sa.ForeignKeyConstraint(['account_id'], ['accounts.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['source_id'], ['sources.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('account_id', 'id')
    )
    op.create_index('ix_chats_account_updated', 'chats', ['account_id', 'updated_at', 'id'], unique=False)
    op.create_table('operations',
    sa.Column('account_id', sa.Uuid(), nullable=False),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('chat_id', sa.Uuid(), nullable=False),
    sa.Column('fingerprint', sa.String(length=64), nullable=False),
    sa.ForeignKeyConstraint(['account_id'], ['accounts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('account_id', 'id')
    )
    op.create_table('saved_prompts',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('account_id', sa.Uuid(), nullable=False),
    sa.Column('title', sa.String(length=120), nullable=False),
    sa.Column('instructions', sa.Text(), nullable=False),
    sa.ForeignKeyConstraint(['account_id'], ['accounts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_saved_prompts_account_id'), 'saved_prompts', ['account_id'], unique=False)
    op.create_table('sessions',
    sa.Column('token_hash', sa.String(length=64), nullable=False),
    sa.Column('account_id', sa.Uuid(), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['account_id'], ['accounts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('token_hash')
    )
    op.create_index(op.f('ix_sessions_account_id'), 'sessions', ['account_id'], unique=False)
    op.create_index(op.f('ix_sessions_expires_at'), 'sessions', ['expires_at'], unique=False)
    op.create_table('tags',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('account_id', sa.Uuid(), nullable=False),
    sa.Column('name', sa.String(length=40), nullable=False),
    sa.Column('name_key', sa.String(length=120), nullable=False),
    sa.ForeignKeyConstraint(['account_id'], ['accounts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('account_id', 'id'),
    sa.UniqueConstraint('account_id', 'name_key')
    )
    op.create_table('chat_tags',
    sa.Column('account_id', sa.Uuid(), nullable=False),
    sa.Column('chat_id', sa.Uuid(), nullable=False),
    sa.Column('tag_id', sa.Uuid(), nullable=False),
    sa.ForeignKeyConstraint(['account_id', 'chat_id'], ['chats.account_id', 'chats.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['account_id', 'tag_id'], ['tags.account_id', 'tags.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('account_id', 'chat_id', 'tag_id')
    )
    op.create_index('ix_chat_tags_account_tag', 'chat_tags', ['account_id', 'tag_id'], unique=False)
    op.create_table('turns',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('chat_id', sa.Uuid(), nullable=False),
    sa.Column('operation_id', sa.Uuid(), nullable=False),
    sa.Column('source_id', sa.Uuid(), nullable=False),
    sa.Column('context_version', sa.Integer(), nullable=False),
    sa.Column('range_start', sa.Double(), nullable=False),
    sa.Column('range_end', sa.Double(), nullable=False),
    sa.Column('question', sa.Text(), nullable=True),
    sa.Column('prompt_snapshot', sa.JSON(), nullable=True),
    sa.Column('answer', sa.Text(), nullable=True),
    sa.Column('citations', sa.JSON(), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('error', sa.String(length=50), nullable=True),
    sa.Column('insufficient_evidence', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("status IN ('pending', 'completed', 'failed')"),
    sa.ForeignKeyConstraint(['chat_id'], ['chats.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['source_id'], ['sources.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('chat_id', 'operation_id')
    )
    op.create_index('ix_turns_chat_created', 'turns', ['chat_id', 'created_at', 'id'], unique=False)
    op.create_index('uq_turns_pending_chat', 'turns', ['chat_id'], unique=True, postgresql_where=sa.text("status = 'pending'"))


def downgrade():
    op.drop_index('uq_turns_pending_chat', table_name='turns', postgresql_where=sa.text("status = 'pending'"))
    op.drop_index('ix_turns_chat_created', table_name='turns')
    op.drop_table('turns')
    op.drop_index('ix_chat_tags_account_tag', table_name='chat_tags')
    op.drop_table('chat_tags')
    op.drop_table('tags')
    op.drop_index(op.f('ix_sessions_expires_at'), table_name='sessions')
    op.drop_index(op.f('ix_sessions_account_id'), table_name='sessions')
    op.drop_table('sessions')
    op.drop_index(op.f('ix_saved_prompts_account_id'), table_name='saved_prompts')
    op.drop_table('saved_prompts')
    op.drop_table('operations')
    op.drop_index('ix_chats_account_updated', table_name='chats')
    op.drop_table('chats')
    op.drop_table('sources')
    op.drop_index(op.f('ix_login_attempts_expires_at'), table_name='login_attempts')
    op.drop_table('login_attempts')
    op.drop_table('extraction_leases')
    op.drop_table('daily_quotas')
    op.drop_table('accounts')
