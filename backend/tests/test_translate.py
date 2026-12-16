"""
Seam: Portfolio HTTP API.
Owner CMS can fill empty locales from one original; public pages still store/show that text.
"""

from __future__ import annotations

import pytest

from app.models import convert_chinese_script


async def _owner_token(client, mailer, settings) -> str:
    await client.post(
        "/api/auth/otp/request",
        json={"email": settings.owner_email},
    )
    code = mailer.sent[-1]["code"]
    verified = await client.post(
        "/api/auth/otp/verify",
        json={"email": settings.owner_email, "code": code},
    )
    return verified.cookies["portfolio_session"]


@pytest.mark.asyncio
async def test_guest_cannot_translate(client):
    response = await client.post(
        "/api/owner/translate",
        json={"zh-Hant": "玻璃", "zh-Hans": "", "en": ""},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_empty_source_is_rejected(client, mailer, settings):
    token = await _owner_token(client, mailer, settings)
    response = await client.post(
        "/api/owner/translate",
        json={"zh-Hant": "  ", "zh-Hans": "", "en": ""},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "empty_source"


@pytest.mark.asyncio
async def test_fills_empty_locales_from_traditional_chinese(
    client, mailer, settings
):
    token = await _owner_token(client, mailer, settings)
    source = "玻璃工藝"
    response = await client.post(
        "/api/owner/translate",
        json={"zh-Hant": source, "zh-Hans": "", "en": ""},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["source"] == "zh-Hant"
    assert payload["zh-Hant"] == source
    assert payload["zh-Hans"] == convert_chinese_script(source, "zh-Hans")
    assert payload["en"] == f"en:{source}"
    assert payload["warnings"] == []


@pytest.mark.asyncio
async def test_does_not_overwrite_filled_english(client, mailer, settings):
    token = await _owner_token(client, mailer, settings)
    response = await client.post(
        "/api/owner/translate",
        json={
            "zh-Hant": "玻璃工藝",
            "zh-Hans": "",
            "en": "Glass craft",
            "overwrite": False,
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["en"] == "Glass craft"
    assert payload["zh-Hans"] == convert_chinese_script("玻璃工藝", "zh-Hans")


@pytest.mark.asyncio
async def test_overwrite_replaces_copied_locales(client, mailer, settings):
    token = await _owner_token(client, mailer, settings)
    source = "玻璃工藝"
    response = await client.post(
        "/api/owner/translate",
        json={
            "zh-Hant": source,
            "zh-Hans": source,
            "en": source,
            "overwrite": True,
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["source"] == "zh-Hant"
    assert payload["zh-Hant"] == source
    assert payload["zh-Hans"] == convert_chinese_script(source, "zh-Hans")
    assert payload["en"] == f"en:{source}"


@pytest.mark.asyncio
async def test_overwrite_fills_image_only_locales(client, mailer, settings):
    token = await _owner_token(client, mailer, settings)
    image = "![alt](</api/public/media/content/abc.jpg>)"
    source = f"封面\n\n{image}"
    response = await client.post(
        "/api/owner/translate",
        json={
            "zh-Hant": source,
            "zh-Hans": image,
            "en": image,
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["source"] == "zh-Hant"
    assert "封面" in payload["zh-Hans"]
    assert "封面" in payload["en"] or payload["en"].startswith("en:")
    assert "/api/public/media/content/abc.jpg" in payload["zh-Hans"]


@pytest.mark.asyncio
async def test_english_only_fills_both_chinese(client, mailer, settings):
    token = await _owner_token(client, mailer, settings)
    response = await client.post(
        "/api/owner/translate",
        json={"zh-Hant": "", "zh-Hans": "", "en": "Glass craft"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["source"] == "en"
    assert payload["en"] == "Glass craft"
    assert payload["zh-Hant"] == "zh-Hant:Glass craft"
    assert payload["zh-Hans"] == convert_chinese_script(
        "zh-Hant:Glass craft", "zh-Hans"
    )


@pytest.mark.asyncio
async def test_keeps_markdown_images_and_code(client, mailer, settings):
    token = await _owner_token(client, mailer, settings)
    source = (
        "封面\n\n"
        "![alt](</api/public/media/content/abc.jpg>)\n\n"
        "```python\nprint('繁體')\n```\n"
    )
    response = await client.post(
        "/api/owner/translate",
        json={"zh-Hant": source, "zh-Hans": "", "en": ""},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert "/api/public/media/content/abc.jpg" in payload["zh-Hans"]
    assert "/api/public/media/content/abc.jpg" in payload["en"]
    assert "print('繁體')" in payload["zh-Hans"]
    assert "print('繁體')" in payload["en"]


@pytest.mark.asyncio
async def test_uniapi_translator_succeeds_and_preserves_placeholders():
    import httpx
    from types import SimpleNamespace
    from app.translate import (
        FallbackTranslator,
        GoogleGtxTranslator,
        UniApiTranslator,
        build_translator,
        fill_localized_detail,
    )

    seen_models: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        import json

        body = json.loads(request.content.decode("utf-8"))
        seen_models.append(body["model"])
        text = body["messages"][1]["content"]
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": text.replace("封面", "Cover")
                        }
                    }
                ]
            },
        )

    primary = UniApiTranslator(
        api_key="test-key",
        api_base="https://api.uniapi.io",
        model="deepseek-v4-flash-0731",
        transport=httpx.MockTransport(handler),
    )

    class NeverUsedFallback:
        async def translate(self, text: str, *, source: str, target: str) -> str:
            raise AssertionError("fallback should not be called when AI succeeds")

    translator = FallbackTranslator(primary=primary, fallback=NeverUsedFallback())
    source = "封面\n\n![alt](</api/public/media/content/abc.jpg>)"
    result = await fill_localized_detail(
        {"zh-Hant": source, "zh-Hans": "", "en": ""},
        translator=translator,
    )
    assert result.engine == "ai"
    assert result.warnings == []
    assert seen_models == ["deepseek-v4-flash-0731"]
    assert "Cover" in result.filled["en"]
    assert "/api/public/media/content/abc.jpg" in result.filled["en"]

    # build_translator returns FallbackTranslator when uni_api_key is configured, else GoogleGtxTranslator
    with_key = build_translator(
        SimpleNamespace(
            uni_api_key="sk-key",
            uni_api_base="https://api.uniapi.io",
            public_agent_model="deepseek-v4-flash-0731",
        )
    )
    assert isinstance(with_key, FallbackTranslator)
    assert isinstance(with_key.primary, UniApiTranslator)
    assert isinstance(with_key.fallback, GoogleGtxTranslator)

    without_key = build_translator(
        SimpleNamespace(
            uni_api_key="",
            uni_api_base="https://api.uniapi.io",
            public_agent_model="deepseek-v4-flash-0731",
        )
    )
    assert isinstance(without_key, GoogleGtxTranslator)


@pytest.mark.asyncio
async def test_fallback_translator_recovers_on_ai_error_or_corrupted_placeholder():
    import httpx
    from app.translate import (
        FallbackTranslator,
        ScriptedTranslator,
        UniApiTranslator,
        fill_localized_detail,
    )

    # Case 1: AI returns HTTP 503 -> falls back cleanly
    failing_ai = UniApiTranslator(
        api_key="test-key",
        transport=httpx.MockTransport(lambda req: httpx.Response(503, text="unavailable")),
    )
    res_503 = await fill_localized_detail(
        {"zh-Hant": "太鼓", "zh-Hans": "", "en": ""},
        translator=FallbackTranslator(primary=failing_ai, fallback=ScriptedTranslator()),
    )
    assert res_503.engine == "fallback"
    assert res_503.warnings == []
    assert res_503.filled["en"] == "en:太鼓"

    # Case 2: AI drops shielded @@0@@ placeholder -> placeholder check trips -> falls back cleanly
    corrupting_ai = UniApiTranslator(
        api_key="test-key",
        transport=httpx.MockTransport(
            lambda req: httpx.Response(
                200,
                json={"choices": [{"message": {"content": "Dropped placeholder"}}]},
            )
        ),
    )
    source = "封面 `code_here`"
    res_corrupt = await fill_localized_detail(
        {"zh-Hant": source, "zh-Hans": "", "en": ""},
        translator=FallbackTranslator(
            primary=corrupting_ai, fallback=ScriptedTranslator()
        ),
    )
    assert res_corrupt.engine == "fallback"
    assert res_corrupt.warnings == []
    assert "`code_here`" in res_corrupt.filled["en"]
