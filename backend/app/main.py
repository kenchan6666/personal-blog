from __future__ import annotations

import asyncio
import json
import secrets
from contextlib import asynccontextmanager, suppress
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from beanie import PydanticObjectId, init_beanie
from fastapi import (
    Cookie,
    Depends,
    FastAPI,
    File,
    Header,
    HTTPException,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict, Field
from pymongo import AsyncMongoClient
from redis.asyncio import Redis

from app.agent_proxy import register_agent_routes, sync_stale_knowledge
from app.github_token import persist_github_owner_token, restore_github_owner_token
from app.owner_actor import force_draft_if_service, owner_actor
from app.auth import SESSION_COOKIE, AuthService
from app.avatar import (
    ensure_avatar_dir,
    media_type_for_filename,
    resolve_avatar_path,
    save_avatar_file,
    save_hero_visual_file,
    content_public_url,
)
from app.config import Settings
from app.github import (
    GitHubAuthError,
    GitHubBrowseError,
    GitHubClient,
    GitHubOAuthError,
    GitHubWriteError,
    HttpGitHub,
    cv_repo_payload,
    ensure_owned_cv_repo,
    find_owned_cv_repo,
    list_cv_repo_files,
    match_authorized_repo,
)
from app.mailer import (
    ConsoleMailer,
    FallbackMailer,
    FileDropMailer,
    Mailer,
    ResendMailer,
    SmtpMailer,
)
from app.models import (
    ABOUT_KINDS,
    LOCALES,
    STATUSES,
    AboutModule,
    AgentConversation,
    Article,
    ArticleCategory,
    Comment,
    Journal,
    KnowledgeRecord,
    LinkItem,
    NowItem,
    Resume,
    ResumeTemplate,
    OwnerSecret,
    Project,
    SiteProfile,
    SourceRepo,
    dated,
    empty_localized,
    pick_localized,
)
from app.public_agent import register_public_agent_routes
from app.resume_routes import register_resume_routes
from app.image_variants import intrinsic_size, variant_path
from app.search import SearchDoc, localized_values, run_search
from app.store import bind_store, build_store, current_store, new_document
from app.translate import (
    MachineTranslator,
    build_translator,
    fill_localized_detail,
)


async def check_mongo(mongo: AsyncMongoClient) -> bool:
    try:
        await mongo.admin.command("ping")
        return True
    except Exception:
        return False


async def close_mongo(mongo: AsyncMongoClient) -> None:
    closer = getattr(mongo, "aclose", mongo.close)
    result = closer()
    if hasattr(result, "__await__"):
        await result


async def check_redis(redis: Redis) -> bool:
    try:
        return bool(await redis.ping())
    except Exception:
        return False


class OtpRequestBody(BaseModel):
    email: str = Field(min_length=3, max_length=320)


class OtpVerifyBody(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    code: str = Field(min_length=4, max_length=12)


class LinkInput(BaseModel):
    label: dict[str, str] = Field(default_factory=empty_localized)
    url: str = ""
    order: int = 0


class NowItemInput(BaseModel):
    label: dict[str, str] = Field(default_factory=empty_localized)
    text: dict[str, str] = Field(default_factory=empty_localized)
    note: dict[str, str] = Field(default_factory=empty_localized)
    order: int = 0


class SiteUpdateBody(BaseModel):
    brand: dict[str, str] = Field(default_factory=empty_localized)
    heroHeadline: dict[str, str] = Field(default_factory=empty_localized)
    heroSupport: dict[str, str] = Field(default_factory=empty_localized)
    heroCtaProjects: dict[str, str] = Field(default_factory=empty_localized)
    heroCtaArticles: dict[str, str] = Field(default_factory=empty_localized)
    bio: dict[str, str] = Field(default_factory=empty_localized)
    skills: dict[str, str] = Field(default_factory=empty_localized)
    experience: dict[str, str] = Field(default_factory=empty_localized)
    publicEmail: str = ""
    links: list[LinkInput] = Field(default_factory=list)
    nowItems: list[NowItemInput] | None = None
    heroVisualPosX: float = 50
    heroVisualPosY: float = 50
    heroVisualScale: float = 100
    heroVisualBlur: float = 0
    articlesLead: dict[str, str] = Field(default_factory=empty_localized)
    aboutLead: dict[str, str] = Field(default_factory=empty_localized)
    aboutEmpty: dict[str, str] = Field(default_factory=empty_localized)


class ProjectBody(BaseModel):
    slug: str = Field(min_length=1, max_length=80)
    title: dict[str, str] = Field(default_factory=empty_localized)
    summary: dict[str, str] = Field(default_factory=empty_localized)
    body: dict[str, str] = Field(default_factory=empty_localized)
    status: str = "draft"
    order: int = 0


class SourceRepoBody(BaseModel):
    fullName: str = Field(min_length=1, max_length=200)


class ArticleBody(BaseModel):
    slug: str = Field(min_length=1, max_length=80)
    title: dict[str, str] = Field(default_factory=empty_localized)
    summary: dict[str, str] = Field(default_factory=empty_localized)
    body: dict[str, str] = Field(default_factory=empty_localized)
    status: str = "draft"
    order: int = 0
    relatedProjectSlug: str = ""
    categorySlug: str = ""


class ArticleCategoryBody(BaseModel):
    slug: str = Field(min_length=1, max_length=80)
    title: dict[str, str] = Field(default_factory=empty_localized)
    order: int = 0


class CommentSubmitBody(BaseModel):
    displayName: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=320)
    body: str = Field(min_length=1, max_length=4000)


class OwnerReplyBody(BaseModel):
    body: str = Field(min_length=1, max_length=4000)


class JournalBody(BaseModel):
    model_config = ConfigDict(extra="allow")
    slug: str = Field(min_length=1, max_length=80)
    title: dict[str, str] = Field(default_factory=empty_localized)
    summary: dict[str, str] = Field(default_factory=empty_localized)
    body: dict[str, str] = Field(default_factory=empty_localized)
    status: str = "draft"
    order: int = 0


class AboutModuleBody(BaseModel):
    slug: str = Field(min_length=1, max_length=80)
    kind: str = "custom"
    title: dict[str, str] = Field(default_factory=empty_localized)
    body: dict[str, str] = Field(default_factory=empty_localized)
    status: str = "draft"
    order: int = 0


def clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


async def get_or_create_site() -> SiteProfile:
    store = current_store()
    site = await store.find_one(SiteProfile)
    if site is None:
        site = new_document(SiteProfile)
        await store.insert(site)
    return site


GITHUB_STATE_TTL = 600
GITHUB_TOKEN_KEY = "github:owner_token"
# Set when GitHub answers 401 for the stored owner token (revoked/expired).
GITHUB_TOKEN_INVALID_KEY = "github:owner_token_invalid"
GITHUB_TOKEN_INVALID_TTL = 600


def _gmail_smtp(settings: Settings) -> SmtpMailer:
    return SmtpMailer(
        host=settings.smtp_host,
        port=settings.smtp_port,
        username=settings.smtp_user,
        password=settings.smtp_password,
        from_addr=settings.smtp_from or settings.smtp_user,
    )


def _build_mail_chain(settings: Settings, backend: str) -> Mailer:
    """resend: Resend -> Gmail SMTP -> owner-only file. smtp: SMTP -> file."""
    routes: list[tuple[str, Mailer]] = []
    if backend == "resend":
        if settings.resend_api_key.strip():
            routes.append(
                (
                    "resend",
                    ResendMailer(
                        api_key=settings.resend_api_key,
                        from_addr=settings.resend_from or settings.smtp_from,
                    ),
                )
            )
        else:
            print("[mail] MAIL_BACKEND=resend but RESEND_API_KEY is empty", flush=True)
    # Gmail SMTP: the main route for MAIL_BACKEND=smtp, the fallback for
    # resend once an app password is configured.
    if backend != "resend" or settings.smtp_password.strip():
        routes.append(("smtp", _gmail_smtp(settings)))
    return FallbackMailer(routes, FileDropMailer(settings.otp_fallback_file))


def create_app(
    settings: Settings | None = None,
    mailer: Mailer | None = None,
    github: GitHubClient | None = None,
    translator: MachineTranslator | None = None,
    redis: Redis | None = None,
) -> FastAPI:
    settings = settings or Settings()
    backend = settings.mail_backend.lower()
    if mailer is not None:
        resolved_mailer: Mailer = mailer
    elif backend == "console":
        resolved_mailer = ConsoleMailer()
    else:
        resolved_mailer = _build_mail_chain(settings, backend)
    resolved_github: GitHubClient = github or HttpGitHub(
        client_id=settings.github_client_id,
        client_secret=settings.github_client_secret,
        callback_url=settings.github_oauth_callback_url,
    )
    resolved_translator: MachineTranslator = translator or build_translator(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app_redis = redis
        owns_redis = app_redis is None
        if app_redis is None:
            app_redis = Redis.from_url(settings.redis_url, decode_responses=True)
            await app_redis.ping()
        mongo = None
        store = build_store(settings.mongo_uri, settings.local_data_dir)
        if settings.uses_mongo:
            mongo = AsyncMongoClient(settings.mongo_uri)
            await init_beanie(
                database=mongo[settings.mongo_db],
                document_models=[
                    SiteProfile,
                    Project,
                    ArticleCategory,
                    Article,
                    Journal,
                    AboutModule,
                    Comment,
                    AgentConversation,
                    KnowledgeRecord,
                    OwnerSecret,
                    ResumeTemplate,
                    Resume,
                ],
            )
        bind_store(store)
        await restore_github_owner_token(app_redis, GITHUB_TOKEN_KEY)
        avatar_dir = ensure_avatar_dir(settings.avatar_dir)
        print(f"[media] dir={avatar_dir}", flush=True)
        app.state.mongo = mongo
        app.state.store = store
        app.state.redis = app_redis
        app.state.settings = settings
        app.state.mailer = resolved_mailer
        app.state.github = resolved_github
        app.state.translator = resolved_translator
        app.state.avatar_dir = avatar_dir
        app.state.auth = AuthService(
            redis=app_redis,
            settings=settings,
            mailer=resolved_mailer,
        )
        print(
            f"[mail] backend={settings.mail_backend} mailer={type(resolved_mailer).__name__}"
            + (
                " routes="
                + "->".join(name for name, _ in resolved_mailer.routes)
                + "->file"
                if isinstance(resolved_mailer, FallbackMailer)
                else ""
            ),
            flush=True,
        )
        if backend == "smtp":
            print(
                "[mail] Gmail SMTP from Compute Engine can be blocked; "
                "prefer MAIL_BACKEND=resend with SMTP as the fallback.",
                flush=True,
            )
        print(
            f"[store] kind={store.kind} mongo={'on' if settings.uses_mongo else 'off'}",
            flush=True,
        )
        sync_task = asyncio.create_task(sync_stale_knowledge(settings))
        try:
            yield
        finally:
            sync_task.cancel()
            with suppress(asyncio.CancelledError):
                await sync_task
            if owns_redis:
                await app_redis.aclose()
            if mongo is not None:
                await close_mongo(mongo)
            bind_store(None)

    app = FastAPI(title="Portfolio API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.mailer = resolved_mailer
    app.state.translator = resolved_translator

    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins or ["http://localhost:3000"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def get_auth() -> AuthService:
        return app.state.auth

    trusted_origins = {
        o.rstrip("/") for o in origins
    }
    success_origin = urlparse(settings.github_oauth_success_url)
    if success_origin.scheme and success_origin.netloc:
        trusted_origins.add(f"{success_origin.scheme}://{success_origin.netloc}")

    def request_origin(request: Request) -> str:
        proto = request.headers.get("x-forwarded-proto") or request.url.scheme
        host = request.headers.get("host") or request.url.netloc
        return f"{proto}://{host}"

    def ensure_same_origin(request: Request) -> None:
        """CSRF guard for cookie-authenticated, state-changing requests."""
        if request.method in {"GET", "HEAD", "OPTIONS"}:
            return
        origin = request.headers.get("origin")
        if origin:
            origin = origin.rstrip("/")
            if origin in trusted_origins or origin == request_origin(request):
                return
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="bad_origin")
        fetch_site = request.headers.get("sec-fetch-site")
        if fetch_site and fetch_site not in {"same-origin", "none"}:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="bad_origin")

    def client_ip(request: Request) -> str | None:
        # nginx overwrites X-Real-IP with $remote_addr; the API port itself is
        # not published, so this header is trustworthy here.
        real = (request.headers.get("x-real-ip") or "").strip()
        if real:
            return real
        return request.client.host if request.client else None

    @app.post("/api/lab/media")
    async def public_media(request: Request):
        from .lab_media import lookup
        ensure_same_origin(request)
        return await lookup(request, client_ip(request) or "unknown")

    def set_session_cookie(response: Response, token: str) -> None:
        response.set_cookie(
            SESSION_COOKIE,
            token,
            max_age=settings.session_ttl_seconds,
            path="/api",
            httponly=True,
            secure=settings.session_cookie_secure,
            samesite=settings.session_cookie_samesite,  # type: ignore[arg-type]
        )

    def clear_session_cookie(response: Response) -> None:
        response.delete_cookie(
            SESSION_COOKIE,
            path="/api",
            httponly=True,
            secure=settings.session_cookie_secure,
            samesite=settings.session_cookie_samesite,  # type: ignore[arg-type]
        )

    async def require_owner(
        request: Request,
        authorization: str | None = Header(default=None),
        session_cookie: str | None = Cookie(default=None, alias=SESSION_COOKIE),
        auth: AuthService = Depends(get_auth),
    ) -> str:
        scheme, _, token = (authorization or "").partition(" ")
        if scheme.lower() != "bearer":
            token = ""
        service_token = settings.agent_service_token.strip()
        if token and service_token and secrets.compare_digest(token, service_token):
            owner_actor.set("service")
            return settings.owner_email
        if token:
            # Explicit bearer header: not sent automatically by browsers.
            email = await auth.resolve_session(token)
        else:
            ensure_same_origin(request)
            email = await auth.resolve_session(session_cookie or None)
        owner_actor.set("session")
        return email

    @app.api_route("/api/owner/lab/media", methods=["GET", "PUT", "DELETE"])
    async def lab_settings(request: Request, owner: str = Depends(require_owner)):
        from .lab_provider import key, stats
        if owner_actor.get() != "session":
            raise HTTPException(403)
        if request.method == "PUT":
            if request.headers.get("content-type", "").split(";")[0] != "text/plain":
                raise HTTPException(415)
            raw = bytearray()
            async for chunk in request.stream():
                if len(raw) + len(chunk) > 512:
                    raise HTTPException(413)
                raw.extend(chunk)
            token = raw.strip()
            if not 20 <= len(token) <= 512 or not all(33 <= b <= 126 for b in token):
                raise HTTPException(400, "invalid_key")
            await key(token.decode("ascii"))
        elif request.method == "DELETE":
            await key("")
        return await stats(app.state.redis)

    register_agent_routes(app, require_owner)
    register_public_agent_routes(app)
    register_resume_routes(app, require_owner)

    @app.get("/api/health")
    async def health(response: Response) -> dict[str, str]:
        redis: Redis = app.state.redis
        redis_up = await check_redis(redis)
        if settings.uses_mongo:
            mongo_up = await check_mongo(app.state.mongo)
            storage = "up" if mongo_up else "down"
            healthy = mongo_up and redis_up
        else:
            storage = "local"
            healthy = redis_up
        payload = {
            "status": "ok" if healthy else "degraded",
            "mongo": storage,
            "redis": "up" if redis_up else "down",
        }
        if payload["status"] != "ok":
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return payload

    @app.post("/api/auth/otp/request")
    async def otp_request(
        body: OtpRequestBody,
        request: Request,
        auth: AuthService = Depends(get_auth),
    ) -> dict[str, str]:
        print(f"[otp] request received for {body.email}", flush=True)
        try:
            await auth.request_otp(body.email, ip=client_ip(request))
        except HTTPException:
            raise
        except Exception as exc:
            print(f"[otp] failed: {type(exc).__name__}: {exc}", flush=True)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="smtp_failed",
            ) from None
        return {"status": "sent"}

    @app.post("/api/auth/otp/verify")
    async def otp_verify(
        body: OtpVerifyBody,
        request: Request,
        response: Response,
        auth: AuthService = Depends(get_auth),
    ) -> dict[str, str]:
        ensure_same_origin(request)
        token = await auth.verify_otp(body.email, body.code, ip=client_ip(request))
        set_session_cookie(response, token)
        # The token travels only in the HttpOnly cookie, never to page scripts.
        return {"status": "ok"}

    @app.post("/api/auth/logout")
    async def logout(
        request: Request,
        response: Response,
        session_cookie: str | None = Cookie(default=None, alias=SESSION_COOKIE),
        auth: AuthService = Depends(get_auth),
    ) -> dict[str, str]:
        ensure_same_origin(request)
        await auth.revoke_session(session_cookie)
        clear_session_cookie(response)
        return {"status": "signed_out"}

    @app.get("/api/auth/me")
    async def me(email: str = Depends(require_owner)) -> dict[str, str]:
        return {"email": email, "role": "owner"}

    @app.post("/api/owner/translate")
    async def owner_translate(
        body: dict[str, Any],
        _: str = Depends(require_owner),
    ) -> dict[str, object]:
        overwrite = bool(body.get("overwrite", True))
        try:
            result = await fill_localized_detail(
                {locale: str(body.get(locale) or "") for locale in LOCALES},
                translator=app.state.translator,
                overwrite=overwrite,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from None
        return {
            **result.filled,
            "source": result.source,
            "warnings": result.warnings,
            "engine": result.engine,
        }

    @app.get("/api/public/site")
    async def public_site(locale: str = "zh-Hant") -> dict[str, Any]:
        locale = normalize_locale(locale)
        site = await get_or_create_site()
        return site.resolve(locale)

    @app.get("/api/owner/site")
    async def owner_get_site(
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        site = await get_or_create_site()
        return site.to_owner_dict()

    @app.put("/api/owner/site")
    async def owner_put_site(
        body: SiteUpdateBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        site = await get_or_create_site()
        site.brand = body.brand
        site.hero_headline = body.heroHeadline
        site.hero_support = body.heroSupport
        site.hero_cta_projects = body.heroCtaProjects
        site.hero_cta_articles = body.heroCtaArticles
        site.bio = body.bio
        site.skills = body.skills
        site.experience = body.experience
        site.public_email = body.publicEmail
        site.links = [
            LinkItem(label=item.label, url=item.url, order=item.order)
            for item in body.links
        ]
        if body.nowItems is not None:
            site.now_items = [
                NowItem(
                    label=item.label,
                    text=item.text,
                    note=item.note,
                    order=item.order,
                )
                for item in body.nowItems
            ]
            has_content = any(
                any(v.strip() for v in item.label.values())
                or any(v.strip() for v in item.text.values())
                for item in site.now_items
            )
            site.now_updated_at = (
                datetime.now(timezone.utc).strftime("%Y-%m-%d")
                if has_content
                else ""
            )
        site.hero_visual_pos_x = clamp(body.heroVisualPosX, 0, 100)
        site.hero_visual_pos_y = clamp(body.heroVisualPosY, 0, 100)
        site.hero_visual_scale = clamp(body.heroVisualScale, 80, 180)
        site.hero_visual_blur = clamp(body.heroVisualBlur, 0, 48)
        site.articles_lead = body.articlesLead
        site.about_lead = body.aboutLead
        site.about_empty = body.aboutEmpty
        await current_store().save(site)
        return site.to_owner_dict()

    @app.post("/api/owner/avatar")
    async def owner_upload_avatar(
        file: UploadFile = File(...),
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        site = await get_or_create_site()
        settings: Settings = app.state.settings
        directory: Path = app.state.avatar_dir
        filename = await save_avatar_file(
            file,
            directory=directory,
            max_bytes=settings.avatar_max_bytes,
            previous_filename=site.avatar_filename or None,
        )
        site.avatar_filename = filename
        await current_store().save(site)
        return {"avatarUrl": site.avatar_url()}

    @app.get("/api/public/media/avatar/{filename}")
    async def public_avatar(filename: str) -> FileResponse:
        directory: Path = app.state.avatar_dir
        path = resolve_avatar_path(directory, filename)
        if path is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        media_type = media_type_for_filename(path.name)
        return FileResponse(
            path,
            media_type=media_type,
            headers={"Cache-Control": "public, max-age=86400"},
        )

    @app.post("/api/owner/media")
    async def owner_upload_content_image(
        file: UploadFile = File(...),
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        settings: Settings = app.state.settings
        directory: Path = app.state.avatar_dir
        filename = await save_avatar_file(
            file,
            directory=directory,
            max_bytes=max(settings.avatar_max_bytes, 4 * 1024 * 1024),
            previous_filename=None,
        )
        return {"url": content_public_url(filename)}

    def media_file(filename: str) -> Path:
        directory: Path = app.state.avatar_dir
        path = resolve_avatar_path(directory, filename)
        if path is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        return path

    def media_meta(filename: str) -> dict[str, int]:
        path = media_file(filename)
        try:
            width, height = intrinsic_size(path)
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="not_found"
            ) from None
        return {"width": width, "height": height}

    def serve_media(filename: str, width: int | None) -> FileResponse:
        path = media_file(filename)
        media_type = media_type_for_filename(path.name)
        if width:
            try:
                variant = variant_path(path, width)
            except Exception as exc:
                print(f"[media] variant failed {path.name}: {type(exc).__name__}", flush=True)
                variant = path
            if variant != path:
                path, media_type = variant, "image/webp"
        return FileResponse(
            path,
            media_type=media_type,
            headers={"Cache-Control": "public, max-age=2592000, immutable" if width else "public, max-age=86400"},
        )

    @app.get("/api/public/media/content/{filename}/meta")
    async def public_content_image_meta(filename: str) -> dict[str, int]:
        return media_meta(filename)

    @app.get("/api/public/media/content/{filename}")
    async def public_content_image(filename: str, w: int | None = None) -> FileResponse:
        return serve_media(filename, w)

    @app.post("/api/owner/hero-visual")
    async def owner_upload_hero_visual(
        file: UploadFile = File(...),
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        site = await get_or_create_site()
        settings: Settings = app.state.settings
        directory: Path = app.state.avatar_dir
        filename = await save_hero_visual_file(
            file,
            directory=directory,
            max_bytes=max(settings.avatar_max_bytes, 4 * 1024 * 1024),
            previous_filename=site.hero_visual_filename or None,
        )
        site.hero_visual_filename = filename
        await current_store().save(site)
        return site.to_owner_dict()

    @app.delete("/api/owner/hero-visual")
    async def owner_clear_hero_visual(
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        site = await get_or_create_site()
        directory: Path = app.state.avatar_dir
        if site.hero_visual_filename:
            old = directory / Path(site.hero_visual_filename).name
            old.unlink(missing_ok=True)
        site.hero_visual_filename = ""
        await current_store().save(site)
        return site.to_owner_dict()

    @app.get("/api/public/media/hero/{filename}/meta")
    async def public_hero_visual_meta(filename: str) -> dict[str, int]:
        return media_meta(filename)

    @app.get("/api/public/media/hero/{filename}")
    async def public_hero_visual(filename: str, w: int | None = None) -> FileResponse:
        return serve_media(filename, w)

    def normalize_locale(locale: str) -> str:
        return locale if locale in LOCALES else "zh-Hant"

    def apply_project_body(project: Project, body: ProjectBody) -> None:
        if body.status not in STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_status",
            )
        slug = body.slug.strip().lower()
        if not slug:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_slug",
            )
        project.slug = slug
        project.title = body.title
        project.summary = body.summary
        project.body = body.body
        project.status = force_draft_if_service(body.status, project.status)
        project.order = body.order

    async def publish_owner_record(model: type, record_id: PydanticObjectId) -> dict[str, Any]:
        row = await current_store().get(model, record_id)
        if row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        row.status = "published"
        if hasattr(row, "published_at") and row.published_at is None:
            row.published_at = datetime.now(timezone.utc)
        await current_store().save(row)
        return row.to_owner_dict()

    async def ensure_unique_slug(slug: str, exclude_id: str | None = None) -> None:
        existing = await current_store().find_one(Project, slug=slug)
        if existing is not None and str(existing.id) != exclude_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="slug_taken",
            )

    @app.get("/api/public/projects")
    async def public_projects(locale: str = "zh-Hant") -> list[dict[str, Any]]:
        locale = normalize_locale(locale)
        projects = await current_store().find(Project, status="published")
        projects.sort(key=lambda item: (item.order, item.slug))
        return [item.resolve(locale) for item in projects]

    @app.get("/api/public/projects/{slug}")
    async def public_project(
        slug: str, locale: str = "zh-Hant"
    ) -> dict[str, Any]:
        locale = normalize_locale(locale)
        project = await current_store().find_one(
            Project, slug=slug, status="published"
        )
        if project is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        return project.resolve(locale)

    GITHUB_CACHE_TTL = 120

    async def public_github_access() -> str:
        """Owner token for public reads, or "" to read GitHub anonymously."""
        token = await github_access_token()
        if not token:
            return ""
        redis: Redis = app.state.redis
        if await redis.get(GITHUB_TOKEN_INVALID_KEY):
            return ""
        return token

    async def mark_github_token_invalid() -> None:
        redis: Redis = app.state.redis
        await redis.set(
            GITHUB_TOKEN_INVALID_KEY, "1", ex=GITHUB_TOKEN_INVALID_TTL
        )

    def public_fetcher(repo: SourceRepo, access: str):
        """Cached GitHub read for public pages.

        Uses the owner token when it works; when it is missing or GitHub
        rejects it (401), falls back to the unauthenticated API, which only
        sees public repos and is cached longer to respect the 60 req/h limit.
        """
        state = {"access": access}

        async def fetch(kind: str, ref: str, path: str, call):
            if state["access"]:
                token = state["access"]
                try:
                    # Recheck visibility before authenticated reads, so changing
                    # a public repo to private cannot expose fresh private data
                    # behind a stale DB flag or source cache.
                    if kind == "visibility":
                        return await call(token)
                    return await cached_github(
                        public=True,
                        kind=kind,
                        full_name=repo.full_name,
                        ref=ref,
                        path=path,
                        loader=lambda: call(token),
                    )
                except GitHubAuthError:
                    await mark_github_token_invalid()
                    state["access"] = ""
            return await cached_github(
                kind=kind,
                full_name=repo.full_name,
                ref=ref,
                path=path,
                loader=lambda: call(""),
                anonymous=True,
            )

        return fetch

    def owner_fetcher(repo: SourceRepo, access: str):
        async def fetch(kind: str, ref: str, path: str, call):
            return await cached_github(
                kind=kind,
                full_name=repo.full_name,
                ref=ref,
                path=path,
                loader=lambda: call(access),
            )

        return fetch

    async def published_browsable_source(slug: str):
        project = await current_store().find_one(
            Project, slug=slug, status="published"
        )
        repo = project.source_repo if project is not None else None
        if repo is None or not repo.full_name or repo.private:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        github_client: GitHubClient = app.state.github
        fetch = public_fetcher(repo, await public_github_access())
        try:
            private = await fetch(
                "visibility",
                "-",
                "",
                lambda token: github_client.repo_is_private(
                    access_token=token,
                    owner=repo.owner,
                    name=repo.name,
                ),
            )
        except GitHubBrowseError:
            # Anonymous callers get 404 for private repos: source unavailable.
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        if private:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        return repo, fetch

    async def owner_browsable_source(slug: str) -> tuple[Project, SourceRepo, str]:
        project = await current_store().find_one(Project, slug=slug)
        repo = project.source_repo if project is not None else None
        if repo is None or not repo.full_name:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        access = await github_access_token()
        if not access:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            )
        return project, repo, access

    async def github_source_overview(
        repo: SourceRepo,
        fetch,
        ref: str,
    ) -> dict[str, Any]:
        github_client: GitHubClient = app.state.github
        branches = await fetch(
            "branches",
            "-",
            "",
            lambda token: github_client.list_branches(
                access_token=token,
                owner=repo.owner,
                name=repo.name,
            ),
        )
        branch = ref or repo.default_branch or "main"
        if branches and branch not in branches:
            branch = (
                repo.default_branch
                if repo.default_branch in branches
                else branches[0]
            )
        try:
            readme = await fetch(
                "readme",
                branch,
                "",
                lambda token: github_client.get_readme(
                    access_token=token,
                    owner=repo.owner,
                    name=repo.name,
                    ref=branch,
                ),
            )
        except GitHubAuthError:
            raise
        except GitHubBrowseError:
            readme = {"path": "", "content": ""}
        tree = await fetch(
            "tree",
            branch,
            "",
            lambda token: github_client.list_tree(
                access_token=token,
                owner=repo.owner,
                name=repo.name,
                ref=branch,
                path="",
            ),
        )
        try:
            languages = await fetch(
                "languages",
                "-",
                "",
                lambda token: github_client.get_languages(
                    access_token=token,
                    owner=repo.owner,
                    name=repo.name,
                ),
            )
        except GitHubAuthError:
            raise
        except GitHubBrowseError:
            languages = {}
        return {
            "languages": languages,
            "defaultBranch": repo.default_branch,
            "ref": branch,
            "branches": branches,
            "readme": readme,
            "tree": tree,
        }

    async def cached_github(
        *,
        kind: str,
        full_name: str,
        ref: str,
        path: str,
        loader,
        anonymous: bool = False,
        public: bool = False,
    ):
        redis: Redis = app.state.redis
        # Public responses never reuse owner/private source-cache entries.
        scope = "anon" if anonymous else "public" if public else "src"
        key = f"github:{scope}:{full_name}:{kind}:{ref}:{path}"
        raw = await redis.get(key)
        if raw:
            return json.loads(raw)
        data = await loader()
        ttl = (
            settings.github_anon_cache_ttl_seconds
            if anonymous
            else GITHUB_CACHE_TTL
        )
        await redis.set(key, json.dumps(data), ex=ttl)
        return data

    @app.get("/api/public/projects/{slug}/source")
    async def public_project_source(
        slug: str, ref: str = ""
    ) -> dict[str, Any]:
        repo, fetch = await published_browsable_source(slug)
        try:
            return await github_source_overview(repo, fetch, ref)
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None

    @app.get("/api/public/projects/{slug}/source/tree")
    async def public_project_source_tree(
        slug: str, ref: str = "", path: str = ""
    ) -> dict[str, Any]:
        repo, fetch = await published_browsable_source(slug)
        github_client: GitHubClient = app.state.github
        branch = ref or repo.default_branch or "main"
        try:
            tree = await fetch(
                "tree",
                branch,
                path,
                lambda token: github_client.list_tree(
                    access_token=token,
                    owner=repo.owner,
                    name=repo.name,
                    ref=branch,
                    path=path,
                ),
            )
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        return {"ref": branch, "path": path, "tree": tree}

    @app.get("/api/public/projects/{slug}/source/blob")
    async def public_project_source_blob(
        slug: str, ref: str = "", path: str = ""
    ) -> dict[str, Any]:
        if not path:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="path_required",
            )
        repo, fetch = await published_browsable_source(slug)
        github_client: GitHubClient = app.state.github
        branch = ref or repo.default_branch or "main"
        try:
            blob = await fetch(
                "blob",
                branch,
                path,
                lambda token: github_client.get_blob(
                    access_token=token,
                    owner=repo.owner,
                    name=repo.name,
                    ref=branch,
                    path=path,
                ),
            )
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        return blob

    @app.get("/api/owner/projects/{slug}/source")
    async def owner_project_source(
        slug: str,
        ref: str = "",
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        project, repo, access = await owner_browsable_source(slug)
        try:
            payload = await github_source_overview(
                repo, owner_fetcher(repo, access), ref
            )
        except GitHubAuthError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            ) from None
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        payload["private"] = bool(repo.private)
        payload["status"] = project.status
        payload["htmlUrl"] = repo.html_url
        payload["fullName"] = repo.full_name
        return payload

    @app.get("/api/owner/projects/{slug}/source/tree")
    async def owner_project_source_tree(
        slug: str,
        ref: str = "",
        path: str = "",
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        _project, repo, access = await owner_browsable_source(slug)
        github_client: GitHubClient = app.state.github
        branch = ref or repo.default_branch or "main"
        try:
            tree = await cached_github(
                kind="tree",
                full_name=repo.full_name,
                ref=branch,
                path=path,
                loader=lambda: github_client.list_tree(
                    access_token=access,
                    owner=repo.owner,
                    name=repo.name,
                    ref=branch,
                    path=path,
                ),
            )
        except GitHubAuthError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            ) from None
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        return {
            "ref": branch,
            "path": path,
            "tree": tree,
            "private": bool(repo.private),
        }

    @app.get("/api/owner/projects/{slug}/source/blob")
    async def owner_project_source_blob(
        slug: str,
        ref: str = "",
        path: str = "",
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        if not path:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="path_required",
            )
        _project, repo, access = await owner_browsable_source(slug)
        github_client: GitHubClient = app.state.github
        branch = ref or repo.default_branch or "main"
        try:
            blob = await cached_github(
                kind="blob",
                full_name=repo.full_name,
                ref=branch,
                path=path,
                loader=lambda: github_client.get_blob(
                    access_token=access,
                    owner=repo.owner,
                    name=repo.name,
                    ref=branch,
                    path=path,
                ),
            )
        except GitHubAuthError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            ) from None
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        return {**blob, "private": bool(repo.private)}

    @app.get("/api/owner/projects")
    async def owner_list_projects(
        _: str = Depends(require_owner),
    ) -> list[dict[str, Any]]:
        projects = await current_store().find_all(Project)
        projects.sort(key=lambda item: (item.order, item.slug))
        return [item.to_owner_dict() for item in projects]

    @app.post("/api/owner/projects")
    async def owner_create_project(
        body: ProjectBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        project = new_document(Project)
        apply_project_body(project, body)
        await ensure_unique_slug(project.slug)
        await current_store().insert(project)
        return project.to_owner_dict()

    @app.put("/api/owner/projects/{project_id}")
    async def owner_update_project(
        project_id: PydanticObjectId,
        body: ProjectBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        project = await current_store().get(Project, project_id)
        if project is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        apply_project_body(project, body)
        await ensure_unique_slug(project.slug, exclude_id=str(project.id))
        await current_store().save(project)
        return project.to_owner_dict()

    @app.delete("/api/owner/projects/{project_id}")
    async def owner_delete_project(
        project_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        project = await current_store().get(Project, project_id)
        if project is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        await current_store().delete(project)
        return {"status": "deleted"}

    @app.post("/api/owner/projects/{project_id}/publish")
    async def owner_publish_project(
        project_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        return await publish_owner_record(Project, project_id)

    def github_redirect(*, connected: bool) -> RedirectResponse:
        dest = urlparse(settings.github_oauth_success_url)
        query = dict(parse_qsl(dest.query, keep_blank_values=True))
        query["tab"] = "github"
        query["github"] = "connected" if connected else "error"
        return RedirectResponse(
            urlunparse(dest._replace(query=urlencode(query))),
            status_code=302,
        )

    async def github_access_token() -> str | None:
        redis: Redis = app.state.redis
        token = await redis.get(GITHUB_TOKEN_KEY)
        return str(token) if token else None

    @app.get("/api/owner/github/oauth/start")
    async def owner_github_oauth_start(
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        if not settings.github_client_id.strip():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="github_not_configured",
            )
        redis: Redis = app.state.redis
        github_client: GitHubClient = app.state.github
        state = secrets.token_urlsafe(24)
        await redis.set(f"github:oauth:{state}", "1", ex=GITHUB_STATE_TTL)
        return {"authorizationUrl": github_client.authorization_url(state=state)}

    @app.get("/api/auth/github/callback")
    async def github_oauth_callback(
        code: str = "",
        state: str = "",
    ) -> RedirectResponse:
        redis: Redis = app.state.redis
        github_client: GitHubClient = app.state.github
        stored = await redis.get(f"github:oauth:{state}") if state else None
        if stored:
            await redis.delete(f"github:oauth:{state}")
        if not code or not stored:
            return github_redirect(connected=False)
        try:
            access = await github_client.exchange_code(code=code)
        except GitHubOAuthError:
            return github_redirect(connected=False)
        await redis.set(GITHUB_TOKEN_KEY, access)
        await redis.delete(GITHUB_TOKEN_INVALID_KEY)
        await persist_github_owner_token(access)
        return github_redirect(connected=True)

    def parse_github_full_name(owner: str, name: str) -> str:
        owner_part = owner.strip()
        name_part = name.strip()
        if (
            not owner_part
            or not name_part
            or "/" in owner_part
            or "/" in name_part
            or owner_part in {".", ".."}
            or name_part in {".", ".."}
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_repo",
            )
        return f"{owner_part}/{name_part}"

    async def owner_github_repo(owner: str, name: str) -> tuple[SourceRepo, str]:
        access = await github_access_token()
        if not access:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            )
        github_client: GitHubClient = app.state.github
        try:
            repos = await github_client.list_repos(access_token=access)
        except GitHubOAuthError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            ) from None
        parse_github_full_name(owner, name)
        match = match_authorized_repo(repos, "", owner=owner, name=name)
        if match is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="unknown_repo",
            )
        return SourceRepo.from_github(match), access

    @app.get("/api/owner/github/repos")
    async def owner_github_repos(
        _: str = Depends(require_owner),
    ) -> list[dict[str, Any]]:
        access = await github_access_token()
        if not access:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            )
        github_client: GitHubClient = app.state.github
        try:
            return await github_client.list_repos(access_token=access)
        except GitHubOAuthError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            ) from None

    @app.get("/api/owner/github/account")
    async def owner_github_account(
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        access = await github_access_token()
        if not access:
            return {"connected": False}
        github_client: GitHubClient = app.state.github
        try:
            user = await github_client.get_user(access_token=access)
            repos = await github_client.list_repos(access_token=access)
        except GitHubOAuthError:
            return {"connected": False}
        match = find_owned_cv_repo(repos, user["login"])
        cv_repo = None
        if match is not None:
            files = await list_cv_repo_files(
                github_client, access_token=access, repo=match
            )
            cv_repo = cv_repo_payload(match, files, created=False)
        return {
            "connected": True,
            "login": user.get("login") or "",
            "name": user.get("name") or "",
            "htmlUrl": user.get("htmlUrl") or "",
            "avatarUrl": user.get("avatarUrl") or "",
            "repoCount": len(repos),
            "cvRepo": cv_repo,
        }

    @app.post("/api/owner/github/cv-repo")
    async def owner_ensure_cv_repo(
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        access = await github_access_token()
        if not access:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            )
        github_client: GitHubClient = app.state.github
        try:
            repo, created = await ensure_owned_cv_repo(
                github_client, access_token=access
            )
            files = await list_cv_repo_files(
                github_client, access_token=access, repo=repo
            )
        except GitHubOAuthError:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            ) from None
        except GitHubWriteError:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="github_write_failed",
            ) from None
        return cv_repo_payload(repo, files, created=created)

    @app.get("/api/owner/github/repos/{owner}/{name}")
    async def owner_github_repo_source(
        owner: str,
        name: str,
        ref: str = "",
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        repo, access = await owner_github_repo(owner, name)
        try:
            payload = await github_source_overview(repo, owner_fetcher(repo, access), ref)
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        payload["private"] = bool(repo.private)
        payload["htmlUrl"] = repo.html_url
        payload["fullName"] = repo.full_name
        return payload

    @app.get("/api/owner/github/repos/{owner}/{name}/tree")
    async def owner_github_repo_tree(
        owner: str,
        name: str,
        ref: str = "",
        path: str = "",
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        repo, access = await owner_github_repo(owner, name)
        github_client: GitHubClient = app.state.github
        branch = ref or repo.default_branch or "main"
        try:
            tree = await cached_github(
                kind="tree",
                full_name=repo.full_name,
                ref=branch,
                path=path,
                loader=lambda: github_client.list_tree(
                    access_token=access,
                    owner=repo.owner,
                    name=repo.name,
                    ref=branch,
                    path=path,
                ),
            )
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        return {
            "ref": branch,
            "path": path,
            "tree": tree,
            "private": bool(repo.private),
        }

    @app.get("/api/owner/github/repos/{owner}/{name}/blob")
    async def owner_github_repo_blob(
        owner: str,
        name: str,
        ref: str = "",
        path: str = "",
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        if not path:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="path_required",
            )
        repo, access = await owner_github_repo(owner, name)
        github_client: GitHubClient = app.state.github
        branch = ref or repo.default_branch or "main"
        try:
            blob = await cached_github(
                kind="blob",
                full_name=repo.full_name,
                ref=branch,
                path=path,
                loader=lambda: github_client.get_blob(
                    access_token=access,
                    owner=repo.owner,
                    name=repo.name,
                    ref=branch,
                    path=path,
                ),
            )
        except GitHubBrowseError:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            ) from None
        return {**blob, "private": bool(repo.private)}

    @app.put("/api/owner/projects/{project_id}/source-repo")
    async def owner_attach_source_repo(
        project_id: PydanticObjectId,
        body: SourceRepoBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        project = await current_store().get(Project, project_id)
        if project is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        access = await github_access_token()
        if not access:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="github_not_connected",
            )
        github_client: GitHubClient = app.state.github
        repos = await github_client.list_repos(access_token=access)
        match = next(
            (item for item in repos if item.get("fullName") == body.fullName),
            None,
        )
        if match is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="unknown_repo",
            )
        project.source_repo = SourceRepo.from_github(match)
        await current_store().save(project)
        return project.to_owner_dict()

    def normalize_slug(value: str, *, detail: str = "invalid_slug") -> str:
        slug = value.strip().lower().strip("/")
        if not slug:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=detail,
            )
        return slug

    def slug_candidates(value: str) -> list[str]:
        raw = value.strip()
        clean = raw.lower().strip("/")
        seen: list[str] = []
        for item in (raw, clean, f"/{clean}"):
            if item and item not in seen:
                seen.append(item)
        return seen

    async def find_article_by_slug(
        slug: str, *, published_only: bool = False
    ) -> Article | None:
        store = current_store()
        extras = {"status": "published"} if published_only else {}
        for candidate in slug_candidates(slug):
            article = await store.find_one(Article, slug=candidate, **extras)
            if article is not None:
                return article
        wanted = slug.strip().lower().strip("/")
        articles = (
            await store.find(Article, **extras)
            if extras
            else await store.find_all(Article)
        )
        for article in articles:
            if (article.slug or "").strip().lower().strip("/") == wanted:
                return article
        return None

    async def heal_article_slug(article: Article) -> str:
        clean = normalize_slug(article.slug)
        if article.slug != clean:
            article.slug = clean
            await current_store().save(article)
        return clean

    async def apply_article_body(article: Article, body: ArticleBody) -> None:
        if body.status not in STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_status",
            )
        slug = normalize_slug(body.slug)
        raw_category = (body.categorySlug or "").strip()
        category_slug = ""
        if raw_category:
            wanted = normalize_slug(raw_category)
            category = await current_store().find_one(
                ArticleCategory, slug=wanted
            )
            if category is not None:
                category_slug = category.slug
        article.slug = slug
        article.title = body.title
        article.summary = body.summary
        article.body = body.body
        article.status = force_draft_if_service(body.status, article.status)
        article.order = body.order
        article.related_project_slug = body.relatedProjectSlug.strip().lower()
        article.category_slug = category_slug
        if article.status == "published" and article.published_at is None:
            article.published_at = datetime.now(timezone.utc)

    async def ensure_unique_article_slug(
        slug: str, exclude_id: str | None = None
    ) -> None:
        existing = await current_store().find_one(Article, slug=slug)
        if existing is not None and str(existing.id) != exclude_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="slug_taken",
            )

    async def ensure_unique_category_slug(
        slug: str, exclude_id: str | None = None
    ) -> None:
        existing = await current_store().find_one(ArticleCategory, slug=slug)
        if existing is not None and str(existing.id) != exclude_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="slug_taken",
            )

    async def public_article_payload(article: Article, locale: str) -> dict[str, Any]:
        payload = article.resolve(locale)
        payload["slug"] = await heal_article_slug(article)
        related_slug = article.related_project_slug
        if related_slug:
            project = await current_store().find_one(
                Project, slug=related_slug, status="published"
            )
            if project is not None:
                payload["relatedProject"] = {
                    "slug": project.slug,
                    "title": project.resolve(locale)["title"],
                }
        raw_category = (article.category_slug or "").strip()
        category = (
            await current_store().find_one(ArticleCategory, slug=raw_category)
            if raw_category
            else None
        )
        if category is None:
            if article.category_slug:
                article.category_slug = ""
                await current_store().save(article)
            payload["categorySlug"] = ""
            payload["categoryTitle"] = ""
        else:
            payload["categorySlug"] = category.slug
            payload["categoryTitle"] = pick_localized(category.title, locale)
        return payload

    @app.get("/api/public/article-categories")
    async def public_article_categories(
        locale: str = "zh-Hant",
    ) -> list[dict[str, Any]]:
        locale = normalize_locale(locale)
        categories = await current_store().find_all(ArticleCategory)
        categories.sort(key=lambda item: (item.order, item.slug))
        return [item.resolve(locale) for item in categories]

    @app.get("/api/public/articles")
    async def public_articles(
        locale: str = "zh-Hant",
        category: str | None = None,
    ) -> list[dict[str, Any]]:
        locale = normalize_locale(locale)
        articles = await current_store().find(Article, status="published")
        if category:
            wanted = category.strip().lower()
            articles = [
                item
                for item in articles
                if (item.category_slug or "") == wanted
            ]
        articles.sort(key=lambda item: dated(item.published_at, item.id), reverse=True)
        return [await public_article_payload(item, locale) for item in articles]

    @app.get("/api/public/articles/{slug}")
    async def public_article(
        slug: str, locale: str = "zh-Hant"
    ) -> dict[str, Any]:
        locale = normalize_locale(locale)
        article = await find_article_by_slug(slug, published_only=True)
        if article is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        return await public_article_payload(article, locale)

    @app.get("/api/owner/article-categories")
    async def owner_list_article_categories(
        _: str = Depends(require_owner),
    ) -> list[dict[str, Any]]:
        categories = await current_store().find_all(ArticleCategory)
        categories.sort(key=lambda item: (item.order, item.slug))
        return [item.to_owner_dict() for item in categories]

    @app.post("/api/owner/article-categories")
    async def owner_create_article_category(
        body: ArticleCategoryBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        slug = normalize_slug(body.slug)
        await ensure_unique_category_slug(slug)
        category = new_document(ArticleCategory)
        category.slug = slug
        category.title = body.title
        category.order = body.order
        category.protected = False
        await current_store().insert(category)
        return category.to_owner_dict()

    @app.put("/api/owner/article-categories/{category_id}")
    async def owner_update_article_category(
        category_id: PydanticObjectId,
        body: ArticleCategoryBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        category = await current_store().get(ArticleCategory, category_id)
        if category is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        slug = normalize_slug(body.slug)
        await ensure_unique_category_slug(slug, exclude_id=str(category.id))
        old_slug = category.slug
        category.slug = slug
        category.title = body.title
        category.order = body.order
        category.protected = False
        await current_store().save(category)
        if old_slug != slug:
            store = current_store()
            for article in await store.find(Article, category_slug=old_slug):
                article.category_slug = slug
                await store.save(article)
        return category.to_owner_dict()

    @app.delete("/api/owner/article-categories/{category_id}")
    async def owner_delete_article_category(
        category_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        category = await current_store().get(ArticleCategory, category_id)
        if category is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        store = current_store()
        for article in await store.find(Article, category_slug=category.slug):
            article.category_slug = ""
            await store.save(article)
        await store.delete(category)
        return {"status": "deleted"}

    @app.get("/api/owner/articles")
    async def owner_list_articles(
        _: str = Depends(require_owner),
    ) -> list[dict[str, Any]]:
        articles = await current_store().find_all(Article)
        articles.sort(key=lambda item: (item.order, item.slug))
        return [item.to_owner_dict() for item in articles]

    @app.post("/api/owner/articles")
    async def owner_create_article(
        body: ArticleBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        article = new_document(Article)
        await apply_article_body(article, body)
        await ensure_unique_article_slug(article.slug)
        await current_store().insert(article)
        return article.to_owner_dict()

    @app.put("/api/owner/articles/{article_id}")
    async def owner_update_article(
        article_id: PydanticObjectId,
        body: ArticleBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        article = await current_store().get(Article, article_id)
        if article is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        await apply_article_body(article, body)
        await ensure_unique_article_slug(article.slug, exclude_id=str(article.id))
        await current_store().save(article)
        return article.to_owner_dict()

    @app.post("/api/owner/articles/{article_id}/publish")
    async def owner_publish_article(
        article_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        return await publish_owner_record(Article, article_id)

    @app.delete("/api/owner/articles/{article_id}")
    async def owner_delete_article(
        article_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        article = await current_store().get(Article, article_id)
        if article is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        await current_store().delete(article)
        return {"status": "deleted"}

    def reject_journal_project_link(body: JournalBody) -> None:
        extra = body.model_extra or {}
        if extra.get("relatedProjectSlug"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="journals_have_no_project",
            )

    def apply_journal_body(journal: Journal, body: JournalBody) -> None:
        reject_journal_project_link(body)
        if body.status not in STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_status",
            )
        slug = body.slug.strip().lower()
        if not slug:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_slug",
            )
        journal.slug = slug
        journal.title = body.title
        journal.summary = body.summary
        journal.body = body.body
        journal.status = force_draft_if_service(body.status, journal.status)
        journal.order = body.order
        if journal.status == "published" and journal.published_at is None:
            journal.published_at = datetime.now(timezone.utc)

    async def ensure_unique_journal_slug(
        slug: str, exclude_id: str | None = None
    ) -> None:
        existing = await current_store().find_one(Journal, slug=slug)
        if existing is not None and str(existing.id) != exclude_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="slug_taken",
            )

    @app.get("/api/public/journals")
    async def public_journals(locale: str = "zh-Hant") -> list[dict[str, Any]]:
        locale = normalize_locale(locale)
        journals = await current_store().find(Journal, status="published")
        journals.sort(key=lambda item: dated(item.published_at, item.id), reverse=True)
        return [item.resolve(locale) for item in journals]

    @app.get("/api/public/journals/{slug}")
    async def public_journal(
        slug: str, locale: str = "zh-Hant"
    ) -> dict[str, Any]:
        locale = normalize_locale(locale)
        journal = await current_store().find_one(
            Journal, slug=slug, status="published"
        )
        if journal is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        return journal.resolve(locale)

    @app.get("/api/owner/journals")
    async def owner_list_journals(
        _: str = Depends(require_owner),
    ) -> list[dict[str, Any]]:
        journals = await current_store().find_all(Journal)
        journals.sort(key=lambda item: (item.order, item.slug))
        return [item.to_owner_dict() for item in journals]

    @app.post("/api/owner/journals")
    async def owner_create_journal(
        body: JournalBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        journal = new_document(Journal)
        apply_journal_body(journal, body)
        await ensure_unique_journal_slug(journal.slug)
        await current_store().insert(journal)
        return journal.to_owner_dict()

    @app.put("/api/owner/journals/{journal_id}")
    async def owner_update_journal(
        journal_id: PydanticObjectId,
        body: JournalBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        journal = await current_store().get(Journal, journal_id)
        if journal is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        apply_journal_body(journal, body)
        await ensure_unique_journal_slug(journal.slug, exclude_id=str(journal.id))
        await current_store().save(journal)
        return journal.to_owner_dict()

    @app.post("/api/owner/journals/{journal_id}/publish")
    async def owner_publish_journal(
        journal_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        return await publish_owner_record(Journal, journal_id)

    @app.delete("/api/owner/journals/{journal_id}")
    async def owner_delete_journal(
        journal_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        journal = await current_store().get(Journal, journal_id)
        if journal is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        await current_store().delete(journal)
        return {"status": "deleted"}

    def apply_about_module_body(module: AboutModule, body: AboutModuleBody) -> None:
        if body.status not in STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_status",
            )
        kind = body.kind.strip().lower() or "custom"
        if kind not in ABOUT_KINDS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_kind",
            )
        slug = body.slug.strip().lower()
        if not slug:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_slug",
            )
        module.slug = slug
        module.kind = kind
        module.title = body.title
        module.body = body.body
        module.status = force_draft_if_service(body.status, module.status)
        module.order = body.order

    async def ensure_unique_about_slug(
        slug: str, exclude_id: str | None = None
    ) -> None:
        existing = await current_store().find_one(AboutModule, slug=slug)
        if existing is not None and str(existing.id) != exclude_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="slug_taken",
            )

    @app.get("/api/public/about")
    async def public_about(locale: str = "zh-Hant") -> list[dict[str, Any]]:
        locale = normalize_locale(locale)
        modules = await current_store().find(AboutModule, status="published")
        modules.sort(key=lambda item: (item.order, item.slug))
        return [item.resolve(locale) for item in modules]

    @app.get("/api/public/search")
    async def public_search(q: str = "", locale: str = "zh-Hant") -> list[dict[str, Any]]:
        locale = normalize_locale(locale)
        if not q.strip():
            return []
        store = current_store()
        categories = {
            item.slug: item for item in await store.find(ArticleCategory)
        }
        docs: list[SearchDoc] = []
        articles = await store.find(Article, status="published")
        articles.sort(key=lambda item: dated(item.published_at, item.id), reverse=True)
        for article in articles:
            payload = await public_article_payload(article, locale)
            category = categories.get(payload["categorySlug"])
            docs.append(
                SearchDoc(
                    kind="article",
                    slug=payload["slug"],
                    title=payload["title"],
                    summary=payload["summary"],
                    body=payload["body"],
                    category_slug=payload["categorySlug"],
                    category_title=payload["categoryTitle"],
                    tags=list(localized_values(category.title)) if category else [],
                    haystack_parts=[
                        *localized_values(article.title, article.summary, article.body),
                        *(localized_values(category.title) if category else []),
                        payload["categorySlug"],
                    ],
                )
            )
        journals = await store.find(Journal, status="published")
        journals.sort(key=lambda item: dated(item.published_at, item.id), reverse=True)
        for journal in journals:
            payload = journal.resolve(locale)
            docs.append(
                SearchDoc(
                    kind="journal",
                    slug=journal.slug,
                    title=payload["title"],
                    summary=payload["summary"],
                    body=payload["body"],
                    haystack_parts=list(
                        localized_values(journal.title, journal.summary, journal.body)
                    ),
                )
            )
        projects = await store.find(Project, status="published")
        projects.sort(key=lambda item: (item.order, item.slug))
        for project in projects:
            payload = project.resolve(locale)
            repo = project.source_repo
            docs.append(
                SearchDoc(
                    kind="project",
                    slug=project.slug,
                    title=payload["title"],
                    summary=payload["summary"],
                    body=payload["body"],
                    haystack_parts=[
                        *localized_values(project.title, project.summary, project.body),
                        repo.full_name if repo else "",
                    ],
                )
            )
        modules = await store.find(AboutModule, status="published")
        modules.sort(key=lambda item: (item.order, item.slug))
        for module in modules:
            payload = module.resolve(locale)
            docs.append(
                SearchDoc(
                    kind="about",
                    slug=module.slug,
                    title=payload["title"],
                    summary="",
                    body=payload["body"],
                    haystack_parts=list(localized_values(module.title, module.body)),
                )
            )
        return run_search(docs, q)

    @app.get("/api/owner/about-modules")
    async def owner_list_about_modules(
        _: str = Depends(require_owner),
    ) -> list[dict[str, Any]]:
        modules = await current_store().find_all(AboutModule)
        modules.sort(key=lambda item: (item.order, item.slug))
        return [item.to_owner_dict() for item in modules]

    @app.post("/api/owner/about-modules")
    async def owner_create_about_module(
        body: AboutModuleBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        module = new_document(AboutModule)
        apply_about_module_body(module, body)
        await ensure_unique_about_slug(module.slug)
        await current_store().insert(module)
        return module.to_owner_dict()

    @app.put("/api/owner/about-modules/{module_id}")
    async def owner_update_about_module(
        module_id: PydanticObjectId,
        body: AboutModuleBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        module = await current_store().get(AboutModule, module_id)
        if module is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        apply_about_module_body(module, body)
        await ensure_unique_about_slug(module.slug, exclude_id=str(module.id))
        await current_store().save(module)
        return module.to_owner_dict()

    @app.post("/api/owner/about-modules/{module_id}/publish")
    async def owner_publish_about_module(
        module_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        return await publish_owner_record(AboutModule, module_id)

    @app.delete("/api/owner/about-modules/{module_id}")
    async def owner_delete_about_module(
        module_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        module = await current_store().get(AboutModule, module_id)
        if module is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        await current_store().delete(module)
        return {"status": "deleted"}

    def public_comment_payload(comment: Comment) -> dict[str, Any]:
        return comment.to_public_dict()

    async def published_comment_target(target_type: str, slug: str):
        if target_type == "article":
            return await find_article_by_slug(slug, published_only=True)
        if target_type == "journal":
            return await current_store().find_one(
                Journal, slug=slug, status="published"
            )
        return None

    async def enforce_comment_rate(ip: str | None) -> None:
        redis: Redis = app.state.redis
        subject = ip or "unknown"
        windows = (
            ("minute", 60, settings.comment_rate_minute),
            ("day", 86400, settings.comment_rate_day),
        )
        for name, ttl, limit in windows:
            key = f"comment:rate:{name}:{subject}"
            count = await redis.incr(key)
            if count == 1:
                await redis.expire(key, ttl)
            if count > limit:
                remaining = await redis.ttl(key)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="comment_rate_limited",
                    headers={"Retry-After": str(max(int(remaining), 1))},
                )

    async def submit_public_comment(
        target_type: str,
        slug: str,
        body: CommentSubmitBody,
        request: Request,
    ) -> dict[str, Any]:
        await enforce_comment_rate(client_ip(request))
        target = await published_comment_target(target_type, slug)
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        name = body.displayName.strip()
        if not name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_name",
            )
        if "@" not in body.email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="invalid_email",
            )
        comment = new_document(
            Comment,
            target_type=target_type,
            target_slug=slug,
            display_name=name,
            email=body.email.strip(),
            body=body.body.strip(),
            status="pending",
        )
        await current_store().insert(comment)
        return public_comment_payload(comment)

    async def list_public_comments(target_type: str, slug: str) -> list[dict[str, Any]]:
        target = await published_comment_target(target_type, slug)
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        comments = await current_store().find(
            Comment,
            target_type=target_type,
            target_slug=slug,
            status="approved",
        )
        return [item.to_public_dict() for item in comments]

    @app.post("/api/public/articles/{slug}/comments")
    async def public_submit_article_comment(
        slug: str, body: CommentSubmitBody, request: Request
    ) -> dict[str, Any]:
        return await submit_public_comment("article", slug, body, request)

    @app.get("/api/public/articles/{slug}/comments")
    async def public_list_article_comments(slug: str) -> list[dict[str, Any]]:
        return await list_public_comments("article", slug)

    @app.post("/api/public/journals/{slug}/comments")
    async def public_submit_journal_comment(
        slug: str, body: CommentSubmitBody, request: Request
    ) -> dict[str, Any]:
        return await submit_public_comment("journal", slug, body, request)

    @app.get("/api/public/journals/{slug}/comments")
    async def public_list_journal_comments(slug: str) -> list[dict[str, Any]]:
        return await list_public_comments("journal", slug)

    async def load_owner_comment(comment_id: PydanticObjectId) -> Comment:
        comment = await current_store().get(Comment, comment_id)
        if comment is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="not_found",
            )
        return comment

    @app.get("/api/owner/comments")
    async def owner_list_comments(
        _: str = Depends(require_owner),
    ) -> list[dict[str, Any]]:
        comments = await current_store().find_all(Comment)
        comments.sort(key=lambda item: str(item.id))
        return [item.to_owner_dict() for item in comments]

    @app.post("/api/owner/comments/{comment_id}/approve")
    async def owner_approve_comment(
        comment_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        comment = await load_owner_comment(comment_id)
        comment.status = "approved"
        await current_store().save(comment)
        return comment.to_owner_dict()

    @app.post("/api/owner/comments/{comment_id}/reject")
    async def owner_reject_comment(
        comment_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        comment = await load_owner_comment(comment_id)
        comment.status = "rejected"
        await current_store().save(comment)
        return comment.to_owner_dict()

    @app.delete("/api/owner/comments/{comment_id}")
    async def owner_delete_comment(
        comment_id: PydanticObjectId,
        _: str = Depends(require_owner),
    ) -> dict[str, str]:
        comment = await load_owner_comment(comment_id)
        await current_store().delete(comment)
        return {"status": "deleted"}

    @app.post("/api/owner/comments/{comment_id}/reply")
    async def owner_reply_comment(
        comment_id: PydanticObjectId,
        body: OwnerReplyBody,
        _: str = Depends(require_owner),
    ) -> dict[str, Any]:
        comment = await load_owner_comment(comment_id)
        comment.owner_reply = body.body.strip()
        await current_store().save(comment)
        return comment.to_owner_dict()

    return app


app = create_app()
