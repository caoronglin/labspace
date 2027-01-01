-- Disable operations without changing or deleting its records. Idempotent migration.
CREATE TABLE IF NOT EXISTS labspace.platform_features (
    name text PRIMARY KEY,
    enabled boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by text NOT NULL DEFAULT ''
);
INSERT INTO labspace.platform_features(name, enabled) VALUES ('lab_operations', false)
ON CONFLICT (name) DO NOTHING;
