-- 用户自建模型 API（仅本人可见；API Key 不返回明文）
CREATE TABLE IF NOT EXISTS labspace.agent_user_apis (
    id          text PRIMARY KEY,
    user_id     text NOT NULL,
    label       text NOT NULL DEFAULT '',
    base_url    text NOT NULL,
    api_key     text NOT NULL DEFAULT '',
    model       text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_user_apis_user_idx
    ON labspace.agent_user_apis (user_id, updated_at DESC);

-- 门户后端以 labspace 账号连接（见 labstack.env LABSPACE_DB_DSN），
-- 迁移常用 postgres 执行，因此显式把属主交给 labspace。
ALTER TABLE labspace.agent_user_apis OWNER TO labspace;
