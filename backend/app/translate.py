from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.models import LOCALES, convert_chinese_script

MAX_CHARS = 20_000
_CJK = {"zh-Hant", "zh-Hans"}
_GTX_LANG = {"zh-Hant": "zh-TW", "zh-Hans": "zh-CN", "en": "en"}
_AI_LANG = {
    "zh-Hant": "Traditional Chinese (繁體中文)",
    "zh-Hans": "Simplified Chinese (简体中文)",
    "en": "natural, concise English",
}
_SHIELD = re.compile(
    r"```[\s\S]*?```"
    r"|`[^`]+`"
    r"|!\[[^\]]*\]\(\s*<?[^)>\s]+>?\s*\)"
    r"|https?://[^\s)<]+"
    r"|/api/public/media/[^\s)<]+"
)
_PLACEHOLDER_RE = re.compile(r"@@\d+@@")
_CHUNK = 1500
_AI_CHUNK = 4000


class MachineTranslator(Protocol):
    async def translate(self, text: str, *, source: str, target: str) -> str: ...


@dataclass(frozen=True)
class TranslationResult:
    filled: dict[str, str]
    source: str
    warnings: list[str]
    engine: str


def _chat_completions_url(base: str) -> str:
    normalized = base.rstrip("/")
    if normalized.endswith("/v1"):
        return f"{normalized}/chat/completions"
    return f"{normalized}/v1/chat/completions"


class UniApiTranslator:
    """Primary AI translator using the OpenAI-compatible UniAPI chat endpoint."""

    def __init__(
        self,
        *,
        api_key: str,
        api_base: str = "https://api.uniapi.io",
        model: str = "deepseek-v4-flash-0731",
        timeout: float = 30.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.api_key = api_key.strip()
        self.api_base = api_base.strip() or "https://api.uniapi.io"
        self.model = model.strip() or "deepseek-v4-flash-0731"
        self.timeout = timeout
        self._transport = transport

    async def translate(self, text: str, *, source: str, target: str) -> str:
        if not text.strip():
            return text
        if not self.api_key:
            raise RuntimeError("uni_api_key_missing")

        url = _chat_completions_url(self.api_base)
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        system_prompt = (
            "You are a precise translator for a developer's personal portfolio and blog.\n"
            f"Translate the user's text from {_AI_LANG[source]} into {_AI_LANG[target]}.\n"
            "Rules:\n"
            "- Preserve all Markdown syntax, headings, lists, links, and line breaks.\n"
            "- Keep every placeholder token matching @@<number>@@ (such as @@0@@, @@1@@) "
            "completely verbatim and in the corresponding position.\n"
            "- Keep technical terms, library names, and brand names accurate.\n"
            "- Output ONLY the translated text with no quotes, preface, or explanation."
        )

        parts: list[str] = []
        client_kwargs: dict[str, Any] = {"timeout": self.timeout}
        if self._transport is not None:
            client_kwargs["transport"] = self._transport

        async with httpx.AsyncClient(**client_kwargs) as client:
            for chunk in _chunks(text, limit=_AI_CHUNK):
                translated = await self._translate_chunk(
                    client,
                    url=url,
                    headers=headers,
                    system_prompt=system_prompt,
                    chunk=chunk,
                )
                expected_tokens = _PLACEHOLDER_RE.findall(chunk)
                if any(tok not in translated for tok in expected_tokens):
                    raise ValueError("placeholder_mismatch")
                parts.append(translated)
        return "".join(parts)

    async def _translate_chunk(
        self,
        client: httpx.AsyncClient,
        *,
        url: str,
        headers: dict[str, str],
        system_prompt: str,
        chunk: str,
    ) -> str:
        base_payload: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": chunk},
            ],
            "stream": False,
            "temperature": 0.2,
            "max_tokens": min(4096, max(512, len(chunk) * 3)),
        }
        payloads = [{**base_payload, "thinking_budget": 0}, base_payload]

        last_response: httpx.Response | None = None
        for idx, payload in enumerate(payloads):
            response = await client.post(url, headers=headers, json=payload)
            last_response = response
            if response.status_code in (400, 422) and idx == 0:
                continue
            response.raise_for_status()
            data = response.json()
            choice = (data.get("choices") or [{}])[0]
            content = (choice.get("message") or {}).get("content")
            if not isinstance(content, str) or not content.strip():
                raise ValueError("empty_ai_translation")
            return content.strip()

        if last_response is not None:
            last_response.raise_for_status()
        raise RuntimeError("ai_translation_failed")


class GoogleGtxTranslator:
    async def translate(self, text: str, *, source: str, target: str) -> str:
        if not text.strip():
            return text
        sl = _GTX_LANG[source]
        tl = _GTX_LANG[target]
        parts: list[str] = []
        async with httpx.AsyncClient(timeout=20.0) as client:
            for chunk in _chunks(text):
                response = await client.get(
                    "https://translate.googleapis.com/translate_a/single",
                    params={
                        "client": "gtx",
                        "sl": sl,
                        "tl": tl,
                        "dt": "t",
                        "q": chunk,
                    },
                )
                response.raise_for_status()
                payload = response.json()
                parts.append(
                    "".join(
                        piece[0]
                        for piece in (payload[0] or [])
                        if piece and piece[0]
                    )
                )
        return "".join(parts)


class FallbackTranslator:
    """Try primary AI translator first; fall back seamlessly to Google GTX on failure."""

    def __init__(
        self,
        *,
        primary: MachineTranslator,
        fallback: MachineTranslator,
        primary_engine: str = "ai",
        fallback_engine: str = "fallback",
    ) -> None:
        self.primary = primary
        self.fallback = fallback
        self.primary_engine = primary_engine
        self.fallback_engine = fallback_engine

    async def translate_with_engine(
        self, text: str, *, source: str, target: str
    ) -> tuple[str, str]:
        try:
            return (
                await self.primary.translate(text, source=source, target=target),
                self.primary_engine,
            )
        except Exception as exc:
            print(
                f"[translate] primary ({self.primary_engine}) {source}->{target} failed: "
                f"{type(exc).__name__}: {exc}; falling back to {self.fallback_engine}",
                flush=True,
            )
            return (
                await self.fallback.translate(text, source=source, target=target),
                self.fallback_engine,
            )

    async def translate(self, text: str, *, source: str, target: str) -> str:
        translated, _ = await self.translate_with_engine(
            text, source=source, target=target
        )
        return translated


def build_translator(settings: Any) -> MachineTranslator:
    fallback = GoogleGtxTranslator()
    api_key = str(getattr(settings, "uni_api_key", "") or "").strip()
    if not api_key:
        return fallback
    api_base = str(getattr(settings, "uni_api_base", "") or "https://api.uniapi.io")
    model = str(
        getattr(settings, "public_agent_model", "") or "deepseek-v4-flash-0731"
    )
    primary = UniApiTranslator(api_key=api_key, api_base=api_base, model=model)
    return FallbackTranslator(primary=primary, fallback=fallback)


class ScriptedTranslator:
    """Test double: prefix with `{target}:` so HTTP tests never hit the network."""

    async def translate(self, text: str, *, source: str, target: str) -> str:
        return f"{target}:{text}"


def _chunks(text: str, *, limit: int = _CHUNK) -> list[str]:
    if len(text) <= limit:
        return [text]
    pieces: list[str] = []
    rest = text
    while rest:
        if len(rest) <= limit:
            pieces.append(rest)
            break
        cut = rest.rfind("\n", 0, limit)
        if cut < limit // 2:
            cut = limit
        pieces.append(rest[:cut])
        rest = rest[cut:]
    return pieces


def _shield(text: str) -> tuple[str, list[str]]:
    held: list[str] = []

    def stash(match: re.Match[str]) -> str:
        held.append(match.group(0))
        return f"@@{len(held) - 1}@@"

    return _SHIELD.sub(stash, text), held


def _restore(text: str, held: list[str]) -> str:
    for index, chunk in enumerate(held):
        text = text.replace(f"@@{index}@@", chunk)
    return text


def _plain_len(text: str) -> int:
    shielded, _ = _shield(text)
    return len(re.sub(r"\s+", "", shielded))


def _pick_source(fields: dict[str, str]) -> str | None:
    best: str | None = None
    best_len = -1
    for locale in LOCALES:
        length = _plain_len(fields.get(locale) or "")
        if length > best_len:
            best_len = length
            best = locale
    return best if best_len > 0 else None


def _normalize(fields: dict[str, str]) -> dict[str, str]:
    return {locale: str(fields.get(locale) or "") for locale in LOCALES}


async def fill_localized_detail(
    fields: dict[str, str],
    *,
    translator: MachineTranslator,
    overwrite: bool = True,
) -> TranslationResult:
    current = _normalize(fields)
    total = sum(len(value) for value in current.values())
    if total > MAX_CHARS:
        raise ValueError("too_long")
    source = _pick_source(current)
    if source is None:
        raise ValueError("empty_source")

    filled = dict(current)
    warnings: list[str] = []
    engines: list[str] = []

    async def write(target: str, origin: str) -> None:
        if target == origin:
            return
        existing = filled[target]
        origin_text = filled[origin]
        if not origin_text.strip():
            return
        if (
            not overwrite
            and _plain_len(existing)
            and existing.strip() != origin_text.strip()
        ):
            return
        try:
            rendered, engine = await _render(
                origin_text,
                source=origin,
                target=target,
                translator=translator,
            )
            filled[target] = rendered
            if engine:
                engines.append(engine)
        except Exception as exc:
            print(
                f"[translate] {origin}->{target} failed: {type(exc).__name__}: {exc}",
                flush=True,
            )
            warnings.append(f"{target}_failed")

    if source == "en":
        await write("zh-Hant", "en")
        await write("zh-Hans", "zh-Hant" if filled["zh-Hant"].strip() else "en")
    elif source == "zh-Hant":
        await write("zh-Hans", "zh-Hant")
        await write("en", "zh-Hant")
    else:
        await write("zh-Hant", "zh-Hans")
        await write("en", "zh-Hans")

    if "ai" in engines:
        resolved_engine = "ai"
    elif "fallback" in engines:
        resolved_engine = "fallback"
    elif "machine" in engines:
        resolved_engine = "machine"
    else:
        resolved_engine = "script"

    return TranslationResult(
        filled=filled,
        source=source,
        warnings=warnings,
        engine=resolved_engine,
    )


async def fill_localized(
    fields: dict[str, str],
    *,
    translator: MachineTranslator,
    overwrite: bool = True,
) -> tuple[dict[str, str], str, list[str]]:
    result = await fill_localized_detail(
        fields,
        translator=translator,
        overwrite=overwrite,
    )
    return result.filled, result.source, result.warnings


async def _render(
    text: str,
    *,
    source: str,
    target: str,
    translator: MachineTranslator,
) -> tuple[str, str]:
    shielded, held = _shield(text)
    if source in _CJK and target in _CJK:
        converted = convert_chinese_script(shielded, target)
        engine = "script"
    elif hasattr(translator, "translate_with_engine"):
        converted, engine = await translator.translate_with_engine(
            shielded, source=source, target=target
        )
    else:
        converted = await translator.translate(
            shielded, source=source, target=target
        )
        engine = "ai" if isinstance(translator, UniApiTranslator) else "machine"
    return _restore(converted, held), engine
