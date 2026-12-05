"""平台配置：全部来自环境变量 / /etc/bioinfo-training/platform.env，代码中不写死主机路径。"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="BIOINFO_",
        env_file="/etc/bioinfo-training/platform.env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ---------- 基础 ----------
    app_name: str = "生物信息学实习实训平台"
    app_slug: str = "bioinfo-training"
    public_url: str = "http://192.0.2.10/apps/bioinfo"
    timezone: str = "Asia/Shanghai"
    debug: bool = False

    # ---------- 数据库 ----------
    database_url: str = "postgresql+psycopg://bioinfo@127.0.0.1:5433/bioinfo"
    db_pool_size: int = 10
    db_max_overflow: int = 20
    db_pool_recycle: int = 1800

    # ---------- 门户 OIDC ----------
    oidc_issuer: str = "http://192.0.2.10/oidc"
    oidc_client_id: str = "bioinfo-training"
    oidc_client_secret: str = ""
    oidc_redirect_uri: str = "http://192.0.2.10/apps/bioinfo/api/v1/auth/callback"
    oidc_allowed_hosts: str = "192.0.2.10,198.51.100.71"
    oidc_scopes: str = "openid profile email groups"
    oidc_verify_tls: bool = True
    oidc_authorization_endpoint: str = ""
    oidc_token_endpoint: str = ""
    oidc_userinfo_endpoint: str = ""
    oidc_jwks_uri: str = ""
    oidc_state_secret: str = "change-me-insecure"
    oidc_state_ttl_seconds: int = 600

    # ---------- 会话 / CSRF ----------
    session_cookie_name: str = "bioinfo_session"
    session_ttl_minutes: int = 720
    session_idle_minutes: int = 720
    csrf_cookie_name: str = "bioinfo_csrf"
    csrf_header_name: str = "X-CSRF-Token"
    cookie_secure: bool = False
    cookie_samesite: str = "lax"

    # ---------- 存储 ----------
    data_root: Path = Path("/srv/labdata/bioinfo-training")
    shared_root: Path = Path("/srv/labdata/bioinfo-training/shared")
    users_root: Path = Path("/srv/labdata/bioinfo-training/users")
    submissions_root: Path = Path("/srv/labdata/bioinfo-training/submissions")
    system_root: Path = Path("/srv/labdata/bioinfo-training/system")
    mamba_root: Path = Path("/srv/labdata/bioinfo-training/shared/mamba")
    mamba_env_name: str = "bioinfo-base"
    mamba_env_path: Path = Path(
        "/srv/labdata/bioinfo-training/shared/mamba/envs/bioinfo-base"
    )

    # ---------- 终端 ----------
    terminal_service_user: str = "bioinfo"
    terminal_shell: str = "/bin/bash"
    cgroup_helper_socket: Path = Path("/run/bioinfo/cgroup.sock")
    cgroup_slice: str = "bioinfo.slice"
    cgroup_unit_prefix: str = "bioinfo-term-"
    terminal_idle_timeout_minutes: int = 60
    terminal_max_sessions_per_user: int = 1
    terminal_history_lines: int = 5000
    terminal_max_upload_bytes: int = 1024 * 1024 * 512

    # ---------- 全局容量（准入控制） ----------
    global_max_active_sessions: int = 10
    global_reserved_memory_mb: int = 4096
    global_total_memory_mb: int = 24576
    global_total_cpus: int = 12

    # ---------- 默认资源配置档 ----------
    default_resource_profile: str = "standard"

    @property
    def raw_dir(self) -> Path:
        return self.shared_root / "raw"

    @property
    def reference_dir(self) -> Path:
        return self.shared_root / "reference"

    @property
    def annotation_dir(self) -> Path:
        return self.shared_root / "annotation"

    @property
    def databases_dir(self) -> Path:
        return self.shared_root / "databases"

    @property
    def environments_root(self) -> Path:
        return self.mamba_root / "envs"


@lru_cache
def get_settings() -> Settings:
    return Settings()


INSECURE_DEFAULTS = {
    "oidc_state_secret": "change-me-insecure",
    "oidc_client_secret": "",
}


def validate_startup() -> None:
    """启动时校验安全相关配置：密钥未配置（或仍是示例默认值）时拒绝启动。

    否则 state cookie 会用公开常量签名（任何人都能伪造登录 CSRF），
    client secret 为空也会让 OIDC 令牌交换直接失败。
    """
    settings = get_settings()
    problems: list[str] = []
    for name, insecure in INSECURE_DEFAULTS.items():
        value = str(getattr(settings, name, "") or "").strip()
        if not value or value == insecure:
            problems.append(f"{name} 未配置（仍为默认值/空值）")
    if problems:
        raise RuntimeError(
            "生物信息学平台安全配置缺失，拒绝启动：" + "；".join(problems) + "。"
            "请在 /etc/bioinfo-training/platform.env 中设置对应的 BIOINFO_* 变量。"
        )
