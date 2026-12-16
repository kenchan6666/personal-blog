"""
Ticket: #12 Single-VM nginx Compose.
Guards the deploy files that must exist for one-host nginx + app + data stores.
"""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_prod_compose_defines_frontend_api_mongo_redis_nginx():
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    for name in ("mongo:", "redis:", "api:", "web:", "nginx:", "certbot:"):
        assert name in compose
    assert "80:80" in compose
    assert "443:443" in compose
    assert "./deployment/nginx:/etc/nginx/portfolio:ro" in compose
    assert "./deployment/nginx/proxy.inc:" not in compose


def test_nginx_proxies_site_and_api():
    proxy = (ROOT / "deployment" / "nginx" / "proxy.inc").read_text(encoding="utf-8")
    http = (ROOT / "deployment" / "nginx" / "http.conf").read_text(encoding="utf-8")
    ssl = (ROOT / "deployment" / "nginx" / "ssl.conf").read_text(encoding="utf-8")
    assert "location = /" in proxy
    assert "return 302 /zh-Hant" in proxy
    assert "proxy_pass http://api:8000/api/" in proxy
    assert "proxy_pass http://web:3000" in proxy
    assert "Authorization" in proxy
    assert "acme-challenge" in http
    assert "listen 443 ssl" in ssl
    assert "/etc/letsencrypt/live/site/fullchain.pem" in ssl


def test_nginx_enables_gzip_without_compressing_sse():
    proxy = (ROOT / "deployment" / "nginx" / "proxy.inc").read_text(encoding="utf-8")
    directives = "\n".join(
        line for line in proxy.splitlines() if not line.lstrip().startswith("#")
    )
    assert "gzip on;" in directives
    assert "application/json" in directives
    assert "text/event-stream" not in directives


def test_deploy_workflow_gates_build_on_ci():
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    deploy = (ROOT / ".github" / "workflows" / "deploy.yml").read_text(encoding="utf-8")
    assert "pytest" in ci
    assert "npm run lint" in ci
    assert "tsc --noEmit" in ci
    assert "npm test" in ci
    assert "uses: ./.github/workflows/ci.yml" in deploy
    assert "needs: verify" in deploy


def test_uniapi_default_model_is_deepseek_v4_flash():
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    env_example = (ROOT / "deployment" / "env.example").read_text(encoding="utf-8")
    config = (ROOT / "backend" / "app" / "config.py").read_text(encoding="utf-8")
    assert "${VIOLA_AGENT_MODEL:-deepseek-v4-flash-0731}" in compose
    assert "VIOLA_AGENT_MODEL=deepseek-v4-flash-0731" in env_example
    assert "PUBLIC_AGENT_MODEL=deepseek-v4-flash-0731" in env_example
    assert 'public_agent_model: str = "deepseek-v4-flash-0731"' in config


def test_sync_uniapi_workflow_is_manual_and_masks_secret():
    workflow = (
        ROOT / ".github" / "workflows" / "sync-uniapi-config.yml"
    ).read_text(encoding="utf-8")
    assert "workflow_dispatch:" in workflow
    assert "push:" not in workflow
    assert "group: production-deploy" in workflow
    assert "::add-mask::" in workflow
    assert "deployment/update_uniapi_env.py" in workflow
    assert "--force-recreate api agent" in workflow
    assert "/api/health" in workflow


def test_update_uniapi_env_script_updates_preserves_and_secures(tmp_path):
    import json
    import os
    import stat
    import subprocess
    import sys

    env_file = tmp_path / ".env"
    env_file.write_text(
        "# comment line\n"
        "PUBLIC_ORIGIN=https://kenchan0522.blog\n"
        "UNI_API_KEY=old-secret-value\n"
        "PUBLIC_AGENT_MODEL=gemini-2.5-flash\n",
        encoding="utf-8",
    )
    os.chmod(env_file, 0o644)

    payload = json.dumps(
        {
            "UNI_API_KEY": "sk-new-test-token-123",
            "PUBLIC_AGENT_MODEL": "deepseek-v4-flash-0731",
            "VIOLA_AGENT_MODEL": "deepseek-v4-flash-0731",
        }
    )
    script = ROOT / "deployment" / "update_uniapi_env.py"
    proc = subprocess.run(
        [sys.executable, str(script), str(env_file)],
        input=payload,
        text=True,
        capture_output=True,
        check=True,
    )
    assert "sk-new-test-token-123" not in proc.stdout
    assert "sk-new-test-token-123" not in proc.stderr

    updated = env_file.read_text(encoding="utf-8")
    assert "# comment line\n" in updated
    assert "PUBLIC_ORIGIN=https://kenchan0522.blog\n" in updated
    assert "UNI_API_KEY=sk-new-test-token-123\n" in updated
    assert "PUBLIC_AGENT_MODEL=deepseek-v4-flash-0731\n" in updated
    assert "VIOLA_AGENT_MODEL=deepseek-v4-flash-0731\n" in updated
    assert "old-secret-value" not in updated
    assert stat.S_IMODE(os.stat(env_file).st_mode) == 0o600


def test_update_uniapi_env_script_rejects_disallowed_key_and_newlines(tmp_path):
    import json
    import subprocess
    import sys

    env_file = tmp_path / ".env"
    env_file.write_text("UNI_API_KEY=keep\n", encoding="utf-8")
    script = ROOT / "deployment" / "update_uniapi_env.py"

    for bad_payload in (
        {"OWNER_EMAIL": "evil@example.com"},
        {"UNI_API_KEY": "abc\nINJECTED=1"},
    ):
        proc = subprocess.run(
            [sys.executable, str(script), str(env_file)],
            input=json.dumps(bad_payload),
            text=True,
            capture_output=True,
        )
        assert proc.returncode != 0
    assert env_file.read_text(encoding="utf-8") == "UNI_API_KEY=keep\n"

