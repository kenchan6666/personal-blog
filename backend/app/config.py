from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8-sig",
        extra="ignore",
    )

    mongo_uri: str = ""
    mongo_db: str = "portfolio"
    redis_url: str = "redis://127.0.0.1:6380/0"
    local_data_dir: str = "data/local"

    @property
    def uses_mongo(self) -> bool:
        return bool(self.mongo_uri.strip())

    owner_email: str = "ynchanhk@gmail.com"
    otp_ttl_seconds: int = 300
    otp_rate_limit: int = 5
    otp_rate_window_seconds: int = 900
    otp_verify_max_failures: int = 5
    otp_verify_lock_seconds: int = 900
    session_ttl_seconds: int = 60 * 60 * 24 * 7
    # Owner session cookie. Secure must stay on in production (HTTPS only);
    # tests and plain-http local dev may turn it off.
    session_cookie_secure: bool = True
    session_cookie_samesite: str = "lax"

    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = "ynchanhk@gmail.com"
    smtp_password: str = ""
    smtp_from: str = "ynchanhk@gmail.com"
    # console | smtp | resend
    # resend = HTTPS to api.resend.com (works on GCP). smtp = Gmail SMTP.
    # OTP codes are never logged; see otp_fallback_file below.
    mail_backend: str = "console"
    resend_api_key: str = ""
    # Sender for Resend (a verified domain address). Falls back to SMTP_FROM.
    resend_from: str = ""
    # With MAIL_BACKEND=resend, Gmail SMTP is tried next when SMTP_PASSWORD
    # is set. If every route fails, the code goes to this owner-only file
    # (never to the logs).
    otp_fallback_file: str = "/tmp/portfolio-otp/latest.txt"

    cors_origins: str = (
        "http://localhost:3000,http://localhost:3001,http://localhost:3002,"
        "http://127.0.0.1:3000,http://127.0.0.1:3001,http://127.0.0.1:3002"
    )

    avatar_dir: str = "data/avatars"
    avatar_max_bytes: int = 2 * 1024 * 1024
    resume_dir: str = "data/resumes"

    # The browser never talks to Viola directly. Owner-authenticated API
    # routes proxy chat traffic to this internal service.
    agent_api_url: str = "http://127.0.0.1:8900"
    agent_internal_token: str = ""
    agent_service_token: str = ""
    agent_upload_max_bytes: int = 10 * 1024 * 1024
    uni_api_key: str = ""
    uni_api_base: str = "https://api.uniapi.io"
    agent_embedding_model: str = "text-embedding-3-small"
    qdrant_url: str = "http://127.0.0.1:6333"
    qdrant_collection: str = "portfolio_about_me"
    # Public comment submissions per client IP (X-Real-IP from nginx).
    comment_rate_minute: int = 3
    comment_rate_day: int = 20
    # Anonymous GitHub fallback (60 req/h per server IP) caches longer.
    github_anon_cache_ttl_seconds: int = 3600

    public_agent_enabled: bool = True
    public_agent_model: str = "deepseek-v4-flash-0731"
    public_agent_max_tokens: int = 4096
    public_agent_rate_minute: int = 4
    public_agent_rate_hour: int = 20
    public_agent_rate_day: int = 40
    public_agent_daily_budget: int = 500
    public_agent_max_concurrent: int = 4
    owner_agent_max_concurrent: int = 3

    github_client_id: str = ""
    github_client_secret: str = ""
    github_oauth_callback_url: str = "http://127.0.0.1:8000/api/auth/github/callback"
    github_oauth_success_url: str = "http://localhost:3000/zh-Hant/admin"
