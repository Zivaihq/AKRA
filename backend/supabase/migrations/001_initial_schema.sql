-- backend/supabase/migrations/001_initial_schema.sql
-- Supabase schema for AKRA
-- Run via: supabase db push

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- PROFILES
-- ============================================================
CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT UNIQUE,
    display_name TEXT,
    avatar_url TEXT,
    plan TEXT DEFAULT 'free' CHECK (plan IN ('free', 'ultra')),
    plan_status TEXT DEFAULT 'active' CHECK (plan_status IN ('active', 'past_due', 'canceled', 'trialing')),
    plan_expires_at TIMESTAMPTZ,
    whop_customer_id TEXT,
    whop_subscription_id TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own profile" ON profiles
    FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Users can update own profile" ON profiles
    FOR UPDATE USING (auth.uid() = id);

-- ============================================================
-- BOARDS
-- ============================================================
CREATE TABLE boards (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Untitled Board',
    ciphertext BYTEA NOT NULL, -- Encrypted board JSON
    nonce BYTEA NOT NULL,      -- AES-GCM nonce
    version INTEGER DEFAULT 1,
    vector_clock JSONB DEFAULT '{}', -- {device_id: counter}
    last_synced_at TIMESTAMPTZ,
    size_bytes BIGINT DEFAULT 0,
    is_deleted BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE boards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner can manage own boards" ON boards
    FOR ALL USING (auth.uid() = owner_id);

CREATE INDEX boards_owner_id_idx ON boards(owner_id);
CREATE INDEX boards_updated_at_idx ON boards(updated_at DESC);

-- ============================================================
-- BOARD VERSIONS (History - keep last 30 per board)
-- ============================================================
CREATE TABLE board_versions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    ciphertext BYTEA NOT NULL,
    nonce BYTEA NOT NULL,
    version INTEGER NOT NULL,
    vector_clock JSONB NOT NULL,
    change_summary TEXT, -- Human-readable summary
    created_by UUID NOT NULL REFERENCES profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE board_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner can view board versions" ON board_versions
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM boards WHERE boards.id = board_versions.board_id AND boards.owner_id = auth.uid())
    );

CREATE INDEX board_versions_board_id_idx ON board_versions(board_id, version DESC);

-- ============================================================
-- SHARES (Read-only share links)
-- ============================================================
CREATE TABLE shares (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    token TEXT UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(24), 'base64url'),
    password_hash TEXT, -- Optional bcrypt hash
    expires_at TIMESTAMPTZ,
    max_views INTEGER,
    view_count INTEGER DEFAULT 0,
    is_revoked BOOLEAN DEFAULT FALSE,
    created_by UUID NOT NULL REFERENCES profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE shares ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner can manage shares" ON shares
    FOR ALL USING (
        EXISTS (SELECT 1 FROM boards WHERE boards.id = shares.board_id AND boards.owner_id = auth.uid())
    );

-- Public read for share token (used by viewer page)
CREATE POLICY "Anyone can read valid share" ON shares
    FOR SELECT USING (
        NOT is_revoked 
        AND (expires_at IS NULL OR expires_at > NOW())
        AND (max_views IS NULL OR view_count < max_views)
    );

-- ============================================================
-- SUBSCRIPTIONS (via Whop)
-- ============================================================
CREATE TABLE subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    whop_membership_id TEXT UNIQUE NOT NULL,
    whop_plan_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'canceled', 'past_due', 'paused', 'trialing')),
    current_period_start TIMESTAMPTZ NOT NULL,
    current_period_end TIMESTAMPTZ NOT NULL,
    cancel_at_period_end BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "User can view own subscriptions" ON subscriptions
    FOR SELECT USING (auth.uid() = user_id);

-- ============================================================
-- DEVICES (for device management and remote sign-out)
-- ============================================================
CREATE TABLE devices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    device_name TEXT NOT NULL,
    device_type TEXT CHECK (device_type IN ('desktop', 'mobile', 'web')),
    platform TEXT, -- macOS, Windows, Linux, iOS, Android
    app_version TEXT,
    last_ip INET,
    last_active_at TIMESTAMPTZ DEFAULT NOW(),
    is_current BOOLEAN DEFAULT FALSE,
    push_token TEXT, -- For future push notifications
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE devices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "User can manage own devices" ON devices
    FOR ALL USING (auth.uid() = user_id);

CREATE INDEX devices_user_id_idx ON devices(user_id);

-- ============================================================
-- AUDIT EVENTS (Security log)
-- ============================================================
CREATE TABLE audit_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL, -- sign_in, token_rotation, vault_reveal, agent_approval, wallet_access, plan_change, share_created, etc.
    metadata JSONB DEFAULT '{}',
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "User can view own audit log" ON audit_events
    FOR SELECT USING (auth.uid() = user_id);

-- Service role can insert (for edge functions)
-- No policy needed - service role bypasses RLS

CREATE INDEX audit_events_user_id_idx ON audit_events(user_id, created_at DESC);

-- ============================================================
-- ORBIT ASSETS (Encrypted file storage references)
-- ============================================================
CREATE TABLE orbit_assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    board_id UUID REFERENCES boards(id) ON DELETE SET NULL,
    storage_path TEXT NOT NULL, -- Path in Supabase Storage
    original_name TEXT NOT NULL,
    mime_type TEXT,
    size_bytes BIGINT NOT NULL,
    ciphertext_hash TEXT, -- SHA-256 of encrypted content for deduplication
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE orbit_assets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "User can manage own assets" ON orbit_assets
    FOR ALL USING (auth.uid() = user_id);

-- ============================================================
-- REALTIME PRESENCE (for multiplayer cursors - behind feature flag)
-- ============================================================
CREATE TABLE presence (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    cursor_x NUMERIC,
    cursor_y NUMERIC,
    cursor_color TEXT,
    selection JSONB,
    last_active_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE presence ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Board collaborators can see presence" ON presence
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM boards WHERE boards.id = presence.board_id AND boards.owner_id = auth.uid())
        OR user_id = auth.uid()
    );

CREATE POLICY "Users can update own presence" ON presence
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own presence" ON presence
    FOR UPDATE USING (auth.uid() = user_id);

-- Cleanup stale presence (pg_cron job)
-- DELETE FROM presence WHERE last_active_at < NOW() - INTERVAL '30 seconds';

-- ============================================================
-- HELPER FUNCTIONS
-- ============================================================

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_boards_updated_at BEFORE UPDATE ON boards
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_subscriptions_updated_at BEFORE UPDATE ON subscriptions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Auto-create profile on user signup
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO profiles (id, username, display_name, avatar_url)
    VALUES (NEW.id, 
            COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email, '@', 1)),
            NEW.raw_user_meta_data->>'full_name',
            NEW.raw_user_meta_data->>'avatar_url')
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- Clean old board versions (keep last 30)
CREATE OR REPLACE FUNCTION cleanup_board_versions()
RETURNS TRIGGER AS $$
BEGIN
    DELETE FROM board_versions
    WHERE board_id = NEW.board_id
    AND version < (
        SELECT version FROM board_versions
        WHERE board_id = NEW.board_id
        ORDER BY version DESC
        LIMIT 1 OFFSET 30
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER cleanup_versions_after_insert
    AFTER INSERT ON board_versions
    FOR EACH ROW EXECUTE FUNCTION cleanup_board_versions();