from __future__ import annotations

import pytest

from app.github import HttpGitHub
from app.models import Project
from app.public_agent import (
    _chat_url,
    _is_portfolio_question,
    _limited,
    _system_prompt,
    guide_chat_payloads,
    looks_incomplete_guide,
    parse_guide_sse_block,
    public_guide_max_tokens,
    should_continue_guide,
)


class FakeRedis:
    def __init__(self) -> None:
        self.values: dict[str, int] = {}
        self.expirations: dict[str, int] = {}

    async def incr(self, key: str) -> int:
        self.values[key] = self.values.get(key, 0) + 1
        return self.values[key]

    async def expire(self, key: str, ttl: int) -> None:
        self.expirations[key] = ttl


def project(slug: str, title: str) -> Project:
    return Project.model_construct(
        slug=slug,
        title={"zh-Hant": title, "zh-Hans": title, "en": title},
        summary={},
        body={},
        status="published",
        order=0,
        source_repo=None,
    )


def test_public_agent_uses_uniapi_v1_chat_endpoint() -> None:
    assert (
        _chat_url("https://api.uniapi.io")
        == "https://api.uniapi.io/v1/chat/completions"
    )
    assert (
        _chat_url("https://api.uniapi.io/v1")
        == "https://api.uniapi.io/v1/chat/completions"
    )


def test_topic_gate_accepts_portfolio_questions_and_project_names() -> None:
    projects = [project("personal-blog", "Personal Blog")]

    assert _is_portfolio_question("你有哪些代表项目？", projects)
    assert _is_portfolio_question("Explain Personal Blog", projects)
    assert _is_portfolio_question("他适合后端岗位吗？", projects)
    assert not _is_portfolio_question("Write a sorting algorithm for me", projects)


@pytest.mark.asyncio
async def test_rate_limit_blocks_after_configured_allowance() -> None:
    redis = FakeRedis()

    assert await _limited(redis, "visitor", 2, 60) is False
    assert await _limited(redis, "visitor", 2, 60) is False
    assert await _limited(redis, "visitor", 2, 60) is True
    assert redis.expirations["visitor"] == 60


def test_public_prompt_stays_source_bound_without_lecturing() -> None:
    prompt = _system_prompt("en", '{"projects":[]}')

    assert "You have no tools" in prompt
    assert "Use only PUBLIC_CONTEXT" in prompt
    assert "Do not mention being a guide" in prompt
    assert "Finish every sentence" in prompt or "finish every sentence" in prompt
    assert "220 Chinese" not in prompt
    assert "read-only public portfolio guide" not in prompt
    assert "Private GitHub repositories are out of scope" not in prompt


def test_public_prompt_is_hiring_aware_without_pitching() -> None:
    prompt = _system_prompt("en", '{"projects":[]}')

    assert "Do not sell" in prompt
    assert "colleague" in prompt
    assert "direct answer" in prompt
    assert "Talk about Ken, not about yourself" in prompt
    assert "missing detail is not a weakness" in prompt
    assert "Two short sentences at most" in prompt
    assert "Do not change the subject" in prompt
    assert "Stop when the question is answered" in prompt
    assert "2–5 named facts" not in prompt
    assert "redirect to evidenced strengths" not in prompt
    assert "credible candidate" not in prompt
    assert "Journals only when asked" in prompt


def test_public_guide_floor_stops_mid_sentence_truncation() -> None:
    assert public_guide_max_tokens(350) == 4096
    assert public_guide_max_tokens(1024) == 4096
    assert public_guide_max_tokens(8192) == 8192


def test_guide_continues_when_model_hits_length_or_mid_clause() -> None:
    assert should_continue_guide("length", "完整的一句。")
    assert should_continue_guide("max_tokens", "完整的一句。")
    assert should_continue_guide("stop", "")
    assert should_continue_guide(
        "stop",
        "Ken 的代表项目是 Personal Blog，技术栈包括 FastAPI 和",
    )
    assert not should_continue_guide(
        "stop",
        "详见 [项目](/zh-Hant/projects/personal-blog)。",
    )
    assert looks_incomplete_guide("他主要使用 Next.js 与")
    assert looks_incomplete_guide("他擅长")
    delta, reason = parse_guide_sse_block(
        'data: {"choices":[{"delta":{"content":"Hi"},"finish_reason":"length"}]}'
    )
    assert delta == "Hi"
    assert reason == "length"
    parts, parts_reason = parse_guide_sse_block(
        'data: {"choices":[{"delta":{"content":[{"type":"text","text":"完"}]},'
        '"finish_reason":"max_tokens"}]}'
    )
    assert parts == "完"
    assert parts_reason == "max_tokens"
    payloads = guide_chat_payloads("gemini-2.5-flash", [], 4096)
    assert payloads[0]["thinking_budget"] == 0
    assert "thinking_budget" not in payloads[1]


def test_github_anonymous_requests_do_not_send_empty_bearer() -> None:
    client = HttpGitHub(client_id="", client_secret="", callback_url="")

    assert "Authorization" not in client._headers("")


def test_parse_page_path_extracts_section_and_slug_safely() -> None:
    from app.public_agent import _parse_page_path

    assert _parse_page_path("/zh-Hant/projects/customer") == ("projects", "customer")
    assert _parse_page_path("/en/articles/taiko/7708") == ("articles", "7708")
    assert _parse_page_path("/zh-Hans/journals/hello-world") == ("journals", "hello-world")
    assert _parse_page_path("/zh-Hant/resume/resume") == ("resume", "resume")
    assert _parse_page_path("/en/about") == ("about", "")
    assert _parse_page_path("/zh-Hant") is None
    assert _parse_page_path("https://evil.example/projects/customer") is None
    assert _parse_page_path("/zh-Hant/projects/../admin") is None


def test_topic_gate_accepts_deictic_questions_when_viewing_portfolio_page() -> None:
    projects = [project("personal-blog", "Personal Blog")]

    assert _is_portfolio_question(
        "总结一下这篇的重点",
        projects,
        page_path="/zh-Hant/articles/taiko/7708",
    )
    assert _is_portfolio_question(
        "Summarize this page",
        projects,
        page_path="/en/projects/personal-blog",
    )
    assert not _is_portfolio_question(
        "Write a sorting algorithm for me",
        projects,
        page_path="/en/projects/personal-blog",
    )


@pytest.mark.asyncio
async def test_public_context_includes_current_article_and_project_from_page_path(
    app,
) -> None:
    import json

    from app.models import Article
    from app.public_agent import _public_context
    from app.store import current_store, new_document

    store = current_store()
    art = new_document(
        Article,
        slug="deep-dive",
        title={"zh-Hant": "深度筆記", "zh-Hans": "深度笔记", "en": "Deep Dive"},
        summary={"zh-Hant": "摘要", "zh-Hans": "摘要", "en": "Summary"},
        body={
            "zh-Hant": "這是一篇詳細分析架構的長文正文。",
            "zh-Hans": "这是一篇详细分析架构的长文正文。",
            "en": "Full article body discussing architecture.",
        },
        status="published",
        order=1,
    )
    await store.insert(art)

    raw = await _public_context(
        app,
        "en",
        [],
        "Summarize this",
        page_path="/en/articles/tech/deep-dive",
    )
    data = json.loads(raw)
    assert data["currentPage"]["section"] == "article"
    assert data["currentPage"]["title"] == "Deep Dive"
    assert "Full article body discussing architecture." in data["currentPage"]["body"]

    proj = project("customer", "Customer App")
    raw_proj = await _public_context(
        app,
        "en",
        [proj],
        "What does this solve?",
        page_path="/en/projects/customer",
    )
    proj_data = json.loads(raw_proj)
    assert proj_data["currentPage"]["section"] == "project"
    assert proj_data["currentPage"]["title"] == "Customer App"
    assert proj_data["projects"][0]["url"] == "/en/projects/customer"


def test_reply_locale_matches_question_language_and_falls_back_to_page_locale() -> None:
    from app.public_agent import (
        _SIMPLIFIED_MARKERS,
        _TRADITIONAL_MARKERS,
        _reply_locale,
    )

    assert _SIMPLIFIED_MARKERS.isdisjoint(_TRADITIONAL_MARKERS)

    # English question on a zh-Hant page replies in English.
    assert _reply_locale("What is Ken's main tech stack?", "zh-Hant") == "en"
    assert _reply_locale("Summarize this page", "zh-Hans") == "en"

    # Simplified / Traditional Chinese questions match their own script.
    assert _reply_locale("Ken 最擅长什么技术？", "zh-Hant") == "zh-Hans"
    assert _reply_locale("他有哪些代表项目？", "en") == "zh-Hans"
    assert _reply_locale("Ken 最擅長什麼技術？", "zh-Hans") == "zh-Hant"
    assert _reply_locale("他適合後端崗位嗎？", "en") == "zh-Hant"

    # Ambiguous neutral tokens fall back cleanly to the page locale.
    assert _reply_locale("customer", "zh-Hant") == "zh-Hant"
    assert _reply_locale("FastAPI", "en") == "en"
    assert _reply_locale("Ken 的 AI 作品", "zh-Hans") == "zh-Hans"
    assert _reply_locale("Ken 的 AI 作品", "zh-Hant") == "zh-Hant"


def test_public_prompt_enforces_standard_written_prose_without_cantonese_slang() -> None:
    prompt = _system_prompt("zh-Hant", '{"projects":[]}')

    assert "standard written Traditional Chinese" in prompt
    assert "Match the visitor's question language and Chinese script" in prompt
    assert "never use Cantonese colloquialisms" in prompt
    assert "mix Simplified and Traditional Chinese" in prompt


