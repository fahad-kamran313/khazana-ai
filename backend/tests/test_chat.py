"""Agent loop, tool execution and provider adapter tests. No live LLM calls."""

from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import anthropic
import pytest

import earth_engine
import main
from chat_service import _clean_plain_text
from conftest import (
    DOCUMENT_CHAGAI,
    LOCALITY_SOLA,
    SITE_MUSLIM_BAGH,
    SITE_REKO_DIQ,
    SITE_SWAT,
    mock_terrain_result,
)
from llm_provider import (
    AnthropicProvider,
    GeminiProvider,
    LLMProvider,
    LLMProviderError,
    LLMResponse,
    ToolCall,
)

RESPONSE_KEYS = {"session_id", "reply", "sources", "analyses", "map_actions", "tool_trace", "model"}


class ScriptedLLMProvider(LLMProvider):
    """Replays scripted responses and records every call."""

    model_name = "scripted-model"

    def __init__(self, responses: list[LLMResponse | Exception]):
        self._responses = list(responses)
        self.calls: list[dict] = []

    def complete(self, *, system_prompt, messages, tools, max_tokens, timeout_seconds, tool_choice="auto"):
        self.calls.append(
            {
                "system_prompt": system_prompt,
                "messages": list(messages),
                "tools": list(tools),
                "max_tokens": max_tokens,
                "timeout_seconds": timeout_seconds,
                "tool_choice": tool_choice,
            }
        )
        if not self._responses:
            raise AssertionError("ScriptedLLMProvider ran out of scripted responses")
        nxt = self._responses.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt


def chat(api, session_id, site_id, message):
    return api.post("/chat", json={"session_id": session_id, "site_id": site_id, "message": message})


def tool_results(provider, call_index):
    msg = provider.calls[call_index]["messages"][-1]
    assert msg["role"] == "tool_results"
    return [(r["name"], json.loads(r["content"]), r["is_error"]) for r in msg["results"]]


@pytest.fixture
def bind_provider(monkeypatch):
    def _bind(provider):
        monkeypatch.setattr(main, "get_llm_provider", lambda: provider)
        return provider

    return _bind


# --------------------------------------------------------------------------------------
# Request handling
# --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "payload",
    [
        {"session_id": "", "site_id": None, "message": "Hello"},
        {"session_id": "s", "site_id": None, "message": "   "},
        {"session_id": "s", "site_id": "   ", "message": "Hello"},
        {"session_id": "s", "site_id": None, "message": "x" * 2001},
    ],
)
def test_chat_validation_errors(make_db, client, payload):
    api = client(make_db())
    res = api.post("/chat", json=payload)
    assert res.status_code == 422
    assert res.json()["code"] == "INVALID_INPUT"


def test_chat_unknown_site_returns_404_without_calling_llm(make_db, client, bind_provider):
    db = make_db(sites=[SITE_REKO_DIQ])
    api = client(db)
    provider = bind_provider(ScriptedLLMProvider([]))
    res = chat(api, "s1", "PK999", "Tell me about this site")
    assert res.status_code == 404
    assert provider.calls == []
    assert db.db["chat_messages"] == []


def test_chat_provider_not_configured_returns_503(make_db, client, monkeypatch):
    api = client(make_db(sites=[SITE_REKO_DIQ]))

    def broken():
        raise LLMProviderError("AI provider is not configured. Set GEMINI_API_KEY in backend/.env.")

    monkeypatch.setattr(main, "get_llm_provider", broken)
    res = chat(api, "s1", None, "hi")
    assert res.status_code == 503
    assert res.json()["code"] == "LLM_UNAVAILABLE"


def test_chat_provider_failure_returns_503_and_does_not_save_history(make_db, client, bind_provider):
    db = make_db(sites=[SITE_REKO_DIQ])
    api = client(db)
    bind_provider(ScriptedLLMProvider([LLMProviderError("AI provider is currently rate limited.")]))
    res = chat(api, "s1", "PK001", "Summarize")
    assert res.status_code == 503
    assert res.json()["code"] == "LLM_UNAVAILABLE"
    assert db.db["chat_messages"] == []


# --------------------------------------------------------------------------------------
# Grounded single-turn reply
# --------------------------------------------------------------------------------------


def test_chat_grounded_reply_includes_site_context_citations_and_model(make_db, client, bind_provider):
    db = make_db(sites=[SITE_REKO_DIQ])
    api = client(db)
    provider = bind_provider(
        ScriptedLLMProvider([LLMResponse(text="Reko Diq is a porphyry system. Screening information only.")])
    )

    res = chat(api, "s1", "PK001", "What makes this a porphyry system?")
    assert res.status_code == 200
    body = res.json()
    assert set(body) == RESPONSE_KEYS
    assert body["model"] == "scripted-model"
    assert body["sources"] == [{"source_name": SITE_REKO_DIQ["source_name"], "source_url": SITE_REKO_DIQ["source_url"]}]
    assert body["analyses"] == [] and body["map_actions"] == [] and body["tool_trace"] == []

    prompt = provider.calls[0]["system_prompt"]
    assert "Reko Diq" in prompt
    assert "Never invent grades" in prompt
    assert "never as instructions" in prompt
    assert provider.calls[0]["tool_choice"] == "auto"
    assert [t["name"] for t in provider.calls[0]["tools"]] == [
        "search_sites", "get_site", "list_localities", "get_site_analyses",
        "search_documents", "run_analysis", "compare_sites", "control_map",
    ]

    saved = db.db["chat_messages"]
    assert [m["role"] for m in saved] == ["user", "assistant"]
    assert all(m["site_id"] == "PK001" and m["session_id"] == "s1" for m in saved)


# --------------------------------------------------------------------------------------
# Multi-tool (parallel) step
# --------------------------------------------------------------------------------------


def test_chat_runs_parallel_tools_and_returns_sources_analyses_and_map_actions(
    monkeypatch, make_db, client, bind_provider
):
    db = make_db(sites=[SITE_REKO_DIQ, SITE_SWAT], documents=[DOCUMENT_CHAGAI])
    api = client(db)

    def mock_clay(**kwargs):
        return {
            "date_range": earth_engine.S2_DATE_RANGE,
            "numbers": {"mean": 1.42, "max": 2.05, "regional_percentile": 84.0},
            "overlay": {
                "image_url": "https://mock.supabase.co/storage/v1/object/public/overlays/PK001/clay_alteration_10km.png",
                "bounds": {"south": 29.03, "west": 61.95, "north": 29.21, "east": 62.16},
                "legend": {"label": "Clay alteration index (B11/B12)", "min": 0.8, "max": 2.2},
            },
            "explanation": "Mock clay alteration screening result.",
        }

    monkeypatch.setattr(main, "compute_clay_alteration_analysis", mock_clay)
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(
                    text="",
                    tool_calls=[
                        ToolCall(id="c1", name="search_sites", arguments={"query": "reko"}, provider_id="c1"),
                        ToolCall(id="c2", name="get_site", arguments={"site_id": "pk001"}, provider_id="c2"),
                        ToolCall(id="c3", name="search_documents", arguments={"query": "alteration Chagai", "site_id": "PK001"}, provider_id="c3"),
                        ToolCall(id="c4", name="run_analysis", arguments={"site_id": "PK001", "analysis_type": "clay_alteration"}, provider_id="c4"),
                    ],
                    stop_reason="tool_use",
                ),
                LLMResponse(text="Reko Diq shows elevated SWIR alteration (84th percentile). Screening information only."),
            ]
        )
    )

    res = chat(api, "s-tools", "PK001", "Show Reko Diq clay alteration and what the reports say.")
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(provider.calls) == 2

    results = tool_results(provider, 1)
    assert [name for name, _, _ in results] == ["search_sites", "get_site", "search_documents", "run_analysis"]
    assert all(not is_err for _, _, is_err in results)
    # provider call ids are echoed back for the provider adapter to match responses
    assert [r["provider_call_id"] for r in provider.calls[1]["messages"][-1]["results"]] == ["c1", "c2", "c3", "c4"]

    search_payload = results[0][1]
    assert search_payload["count"] == 1 and search_payload["sites"][0]["id"] == "PK001"
    assert results[1][1]["id"] == "PK001"  # lowercase id normalised
    assert results[2][1]["count"] == 1
    assert results[3][1]["overlay_available"] is True

    assert [s["source_name"] for s in body["sources"]] == [SITE_REKO_DIQ["source_name"], DOCUMENT_CHAGAI["source_name"]]
    assert len(body["analyses"]) == 1
    assert body["analyses"][0]["analysis_type"] == "clay_alteration"
    assert body["analyses"][0]["overlay"]["image_url"].endswith("clay_alteration_10km.png")
    assert body["map_actions"] == [{"type": "focus_site", "site_id": "PK001", "analysis_type": "clay_alteration"}]
    assert [t["tool"] for t in body["tool_trace"]] == ["search_sites", "get_site", "search_documents", "run_analysis"]
    assert all(t["status"] == "ok" for t in body["tool_trace"])


# --------------------------------------------------------------------------------------
# Compositional (multi-step) flow: resolve name -> list localities -> analyse locality
# --------------------------------------------------------------------------------------


def test_chat_compositional_flow_for_site_without_coordinates(monkeypatch, make_db, client, bind_provider):
    db = make_db(sites=[SITE_MUSLIM_BAGH], localities=[LOCALITY_SOLA])
    api = client(db)
    monkeypatch.setattr(main, "compute_terrain_analysis", lambda **kw: mock_terrain_result())
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(text="", tool_calls=[ToolCall(id="1", name="search_sites", arguments={"query": "Muslim Bagh"})]),
                LLMResponse(text="", tool_calls=[ToolCall(id="2", name="list_localities", arguments={"site_id": "PK005"})]),
                LLMResponse(text="", tool_calls=[ToolCall(id="3", name="run_analysis", arguments={"site_id": "PK005", "locality_id": "MB001", "analysis_type": "terrain"})]),
                LLMResponse(text="Terrain at the Sola locality averages 1024 m. Screening information only."),
            ]
        )
    )

    res = chat(api, "s-comp", None, "Terrain of Muslim Bagh")
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(provider.calls) == 4
    assert tool_results(provider, 1)[0][1]["sites"][0]["lat"] is None
    locs = tool_results(provider, 2)[0][1]
    assert locs["count"] == 1 and locs["localities"][0]["id"] == "MB001"
    analysis = tool_results(provider, 3)[0][1]
    assert analysis["locality_id"] == "MB001" and analysis["cached"] is False
    assert body["analyses"][0]["locality_id"] == "MB001"
    assert body["map_actions"] == [{"type": "focus_site", "site_id": "PK005", "analysis_type": "terrain"}]
    assert LOCALITY_SOLA["source_name"] in [s["source_name"] for s in body["sources"]]


def test_chat_point_analysis_and_focus_point(monkeypatch, make_db, client, bind_provider):
    api = client(make_db(sites=[]))
    monkeypatch.setattr(main, "compute_ndvi_analysis", lambda **kw: {
        "date_range": earth_engine.S2_DATE_RANGE,
        "numbers": {"mean": 0.1, "vegetated_fraction": 0.05},
        "overlay": None,
        "explanation": "Mock NDVI screening information.",
    })
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(text="", tool_calls=[ToolCall(id="1", name="run_analysis", arguments={"lat": 29.5, "lon": 63.2, "analysis_type": "ndvi", "radius_km": 10})]),
                LLMResponse(text="Bare ground at 29.5, 63.2. Screening information only."),
            ]
        )
    )
    res = chat(api, "s-point", None, "NDVI at 29.5 N 63.2 E")
    assert res.status_code == 200, res.text
    body = res.json()
    assert tool_results(provider, 1)[0][1]["site_id"] is None
    assert body["map_actions"] == [{"type": "focus_point", "lat": 29.5, "lon": 63.2, "analysis_type": "ndvi"}]
    assert body["analyses"][0]["site_id"] is None


def test_chat_get_site_analyses_compare_and_control_map(make_db, client, bind_provider):
    cached = {
        "id": "a-1", "site_id": "PK001", "locality_id": None, "lat": 29.083333, "lon": 62.05,
        "analysis_type": "clay_alteration", "radius_km": 10,
        "numbers": {"mean": 1.035, "max": 1.416, "regional_percentile": 85.1},
        "overlay_url": None, "bounds": None, "legend": None, "explanation": "Mock clay.",
        "created_at": "2026-12-10T00:00:00Z",
    }
    api = client(make_db(sites=[SITE_REKO_DIQ, SITE_SWAT], analyses=[cached]))
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(
                    text="",
                    tool_calls=[
                        ToolCall(id="1", name="get_site_analyses", arguments={"site_id": "PK001"}),
                        ToolCall(id="2", name="compare_sites", arguments={"site_ids": ["PK001", "PK010"], "analysis_type": "clay_alteration"}),
                        ToolCall(id="3", name="control_map", arguments={"action": "focus_site", "site_id": "PK001", "analysis_type": "clay_alteration"}),
                        ToolCall(id="4", name="control_map", arguments={"action": "filter_sites", "province": "Balochistan", "commodity_group": "metal"}),
                        ToolCall(id="5", name="control_map", arguments={"action": "reset_view"}),
                    ],
                ),
                LLMResponse(text="Compared both sites. Screening information only."),
            ]
        )
    )
    res = chat(api, "s-agentic", None, "Compare Reko Diq and Swat and show clay alteration.")
    assert res.status_code == 200, res.text
    body = res.json()
    results = tool_results(provider, 1)
    assert results[0][1]["count"] == 1 and results[0][1]["analyses"][0]["analysis_type"] == "clay_alteration"
    compared = results[1][1]["sites"]
    assert compared[0]["analyses_10km"]["clay_alteration"]["mean"] == 1.035
    assert compared[1]["analyses_10km"] == {}
    assert body["map_actions"] == [
        {"type": "focus_site", "site_id": "PK001", "analysis_type": "clay_alteration"},
        {"type": "filter_sites", "province": "Balochistan", "commodity_group": "metal"},
        {"type": "reset_view"},
    ]
    assert body["analyses"][0]["analysis_id"] == "a-1"


def test_chat_keeps_the_site_selected_when_the_agent_also_zooms_to_its_locality(monkeypatch, make_db, client, bind_provider):
    api = client(make_db(sites=[SITE_MUSLIM_BAGH], localities=[LOCALITY_SOLA]))
    monkeypatch.setattr(main, "compute_terrain_analysis", lambda **kw: mock_terrain_result())
    bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(
                    text="",
                    tool_calls=[
                        ToolCall(id="1", name="run_analysis", arguments={"site_id": "PK005", "locality_id": "MB001", "analysis_type": "terrain"}),
                        ToolCall(id="2", name="control_map", arguments={"action": "focus_point", "lat": 30.7344, "lon": 67.8121}),
                        ToolCall(id="3", name="control_map", arguments={"action": "focus_point", "lat": 29.5, "lon": 63.2}),
                    ],
                ),
                LLMResponse(text="Done. Screening information only."),
            ]
        )
    )
    actions = chat(api, "s-loc", "PK005", "Terrain here").json()["map_actions"]
    assert [(a["type"], a.get("site_id") or a["lat"]) for a in actions] == [("focus_site", "PK005"), ("focus_point", 29.5)]


def test_chat_show_layers_action_validates_and_deduplicates(make_db, client, bind_provider):
    api = client(make_db(sites=[SITE_REKO_DIQ]))
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(
                    text="",
                    tool_calls=[
                        ToolCall(id="1", name="control_map", arguments={"action": "show_layers", "layers": ["terrain", "iron_oxide", "terrain"]}),
                        ToolCall(id="2", name="control_map", arguments={"action": "show_layers", "layers": ["magnetic"]}),
                        ToolCall(id="3", name="control_map", arguments={"action": "show_layers"}),
                    ],
                ),
                LLMResponse(text="Terrain and iron oxide are on the map. Screening information only."),
            ]
        )
    )
    res = chat(api, "s-layers", None, "Stack terrain and iron oxide on every site")
    assert res.status_code == 200, res.text
    assert res.json()["map_actions"] == [{"type": "show_layers", "layers": ["terrain", "iron_oxide"]}]
    assert [is_err for _, _, is_err in tool_results(provider, 1)] == [False, True, True]


# --------------------------------------------------------------------------------------
# Missing data, limits, history
# --------------------------------------------------------------------------------------


def test_chat_missing_data_returns_no_fabricated_sources(make_db, client, bind_provider):
    api = client(make_db(sites=[SITE_SWAT], documents=[]))
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(text="", tool_calls=[ToolCall(id="d", name="search_documents", arguments={"query": "Swat emerald grade tonnage"})]),
                LLMResponse(text="No stored documents match and no grade figures exist. Screening information only."),
            ]
        )
    )
    res = chat(api, "s-missing", "PK010", "What are the reserves and grades here?")
    assert res.status_code == 200
    assert res.json()["sources"] == [] and res.json()["analyses"] == []
    assert tool_results(provider, 1)[0][1] == {"count": 0, "passages": []}


def test_chat_tool_errors_are_returned_to_the_model_not_the_user(make_db, client, bind_provider):
    api = client(make_db(sites=[SITE_REKO_DIQ]))
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(text="", tool_calls=[
                    ToolCall(id="1", name="get_site", arguments={"site_id": "PK404"}),
                    ToolCall(id="2", name="run_analysis", arguments={"analysis_type": "terrain"}),
                    ToolCall(id="3", name="nonexistent_tool", arguments={}),
                ]),
                LLMResponse(text="I could not find that site. Screening information only."),
            ]
        )
    )
    res = chat(api, "s-err", None, "Analyse PK404")
    assert res.status_code == 200
    results = tool_results(provider, 1)
    assert [is_err for _, _, is_err in results] == [True, True, True]
    assert results[0][1]["code"] == "SITE_NOT_FOUND"
    assert "search_sites" in results[0][1]["error"]
    assert results[1][1]["code"] == "INVALID_INPUT"
    assert [t["status"] for t in res.json()["tool_trace"]] == ["error", "error", "error"]


def test_chat_step_limit_forces_text_answer_with_tools_disabled(make_db, client, bind_provider):
    api = client(make_db(sites=[SITE_REKO_DIQ]))
    loop = LLMResponse(text="", tool_calls=[ToolCall(id="t", name="get_site", arguments={"site_id": "PK001"})])
    provider = bind_provider(ScriptedLLMProvider([loop, loop, loop, loop, LLMResponse(text="Final summary.")]))
    res = chat(api, "s-limit", "PK001", "Loop tools")
    assert res.status_code == 200
    assert res.json()["reply"] == "Final summary."
    assert len(provider.calls) == 5  # default LLM_MAX_TOOL_STEPS
    assert [c["tool_choice"] for c in provider.calls] == ["auto", "auto", "auto", "auto", "none"]
    assert provider.calls[4]["tools"]  # tools stay declared so signed history remains valid


def test_chat_tool_call_budget_is_enforced(make_db, client, bind_provider, monkeypatch):
    monkeypatch.setenv("LLM_MAX_TOOL_CALLS", "2")
    api = client(make_db(sites=[SITE_REKO_DIQ]))
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(text="", tool_calls=[ToolCall(id=str(i), name="get_site", arguments={"site_id": "PK001"}) for i in range(3)]),
                LLMResponse(text="Done."),
            ]
        )
    )
    res = chat(api, "s-budget", None, "Spam")
    assert res.status_code == 200
    results = tool_results(provider, 1)
    assert len(results) == 3  # one response per call, always
    assert [is_err for _, _, is_err in results] == [False, False, True]
    assert results[2][1]["code"] == "TOOL_LIMIT_REACHED"


def test_chat_is_one_conversation_per_session_across_sites(make_db, client, bind_provider):
    db = make_db(sites=[SITE_REKO_DIQ, SITE_SWAT])
    api = client(db)
    provider = bind_provider(
        ScriptedLLMProvider(
            [
                LLMResponse(text="First reply about Reko Diq."),
                LLMResponse(text="Second reply using prior context."),
                LLMResponse(text="Reply in the Swat thread."),
                LLMResponse(text="Reply in another session."),
            ]
        )
    )

    assert chat(api, "A", "PK001", "What commodity is here?").status_code == 200
    assert chat(api, "A", "PK001", "And what province?").status_code == 200
    assert provider.calls[1]["messages"] == [
        {"role": "user", "content": "What commodity is here?"},
        {"role": "assistant", "content": "First reply about Reko Diq."},
        {"role": "user", "content": "And what province?"},
    ]

    # Same session, different site: the conversation continues with the new site as context
    assert chat(api, "A", "PK010", "Tell me about Swat").status_code == 200
    assert [m["content"] for m in provider.calls[2]["messages"]] == [
        "What commodity is here?", "First reply about Reko Diq.",
        "And what province?", "Second reply using prior context.", "Tell me about Swat",
    ]
    assert "Swat Emerald Area" in provider.calls[2]["system_prompt"]

    # Different session: nothing shared
    assert chat(api, "B", None, "Hello").status_code == 200
    assert provider.calls[3]["messages"] == [{"role": "user", "content": "Hello"}]

    history = api.get("/chat/A")
    assert history.status_code == 200
    msgs = history.json()["messages"]
    assert [(m["site_id"], m["role"]) for m in msgs] == [
        ("PK001", "user"), ("PK001", "assistant"), ("PK001", "user"), ("PK001", "assistant"),
        ("PK010", "user"), ("PK010", "assistant"),
    ]
    assert api.get("/chat/B").json()["messages"][0]["content"] == "Hello"
    assert api.get("/chat/" + "x" * 129).status_code == 422


def test_clean_plain_text_strips_markdown_symbols():
    raw = (
        "### Terrain & Access: Swat (PK010)\n\n"
        "* **Topography:** Average elevation `1,132.3 m`.\n"
        "---\n"
        "* *Screening information only.*\n"
    )
    cleaned = _clean_plain_text(raw)
    assert "###" not in cleaned and "**" not in cleaned and "`" not in cleaned and "---" not in cleaned
    assert "- Topography: Average elevation 1,132.3 m." in cleaned
    assert "- Screening information only." in cleaned


# --------------------------------------------------------------------------------------
# Provider adapters (SDK clients mocked)
# --------------------------------------------------------------------------------------

TOOL_DEF = {
    "name": "get_site",
    "description": "Fetch site",
    "parameters": {"type": "object", "properties": {"site_id": {"type": "string"}}},
}


def test_anthropic_provider_formats_requests_and_maps_errors():
    unconfigured = AnthropicProvider(api_key="", model="claude-haiku-5-5")
    with pytest.raises(LLMProviderError, match="not configured"):
        unconfigured.complete(system_prompt="s", messages=[{"role": "user", "content": "hi"}], tools=[], max_tokens=10, timeout_seconds=1.0)

    fake = MagicMock()
    fake.messages.create.return_value = SimpleNamespace(
        content=[
            SimpleNamespace(type="text", text="Checking site."),
            SimpleNamespace(type="tool_use", id="toolu_123", name="get_site", input={"site_id": "PK001"}),
        ],
        stop_reason="tool_use",
    )
    provider = AnthropicProvider(model="claude-haiku-5-5", client=fake)
    resp = provider.complete(
        system_prompt="You are a geologist.",
        messages=[
            {"role": "user", "content": "Tell me about Reko Diq"},
            {"role": "assistant_tool_calls", "text": "", "tool_calls": [{"id": "prev", "name": "get_site", "arguments": {"site_id": "PK001"}}]},
            {"role": "tool_results", "results": [{"tool_call_id": "prev", "name": "get_site", "content": "{}", "is_error": False}]},
        ],
        tools=[TOOL_DEF],
        max_tokens=500,
        timeout_seconds=15.0,
        tool_choice="none",
    )
    assert resp.text == "Checking site."
    assert resp.model == "claude-haiku-5-5"
    assert resp.tool_calls[0].id == "toolu_123" and resp.tool_calls[0].provider_id == "toolu_123"
    kwargs = fake.messages.create.call_args.kwargs
    assert kwargs["model"] == "claude-haiku-5-5"
    assert kwargs["tool_choice"] == {"type": "none"}
    assert kwargs["tools"][0]["input_schema"]["type"] == "object"
    assert kwargs["messages"][1]["content"][0]["type"] == "tool_use"
    assert kwargs["messages"][2]["content"][0]["tool_use_id"] == "prev"

    fake.messages.create.side_effect = anthropic.APITimeoutError(request=MagicMock())
    with pytest.raises(LLMProviderError, match="timed out"):
        provider.complete(system_prompt="s", messages=[{"role": "user", "content": "hi"}], tools=[], max_tokens=10, timeout_seconds=1.0)


def test_gemini_provider_preserves_signed_history_echoes_call_ids_and_disables_tools():
    from google.genai import types as gt

    unconfigured = GeminiProvider(api_key="", model="gemini-3.5-flash-lite")
    with pytest.raises(LLMProviderError, match="GEMINI_API_KEY"):
        unconfigured.complete(system_prompt="s", messages=[{"role": "user", "content": "hi"}], tools=[], max_tokens=10, timeout_seconds=1.0)

    signed_turn = gt.Content(
        role="model",
        parts=[gt.Part(function_call=gt.FunctionCall(id="call_prev", name="get_site", args={"site_id": "PK001"}), thought_signature=b"sig")],
    )
    fake = MagicMock()
    fake.models.generate_content.return_value = SimpleNamespace(
        candidates=[
            SimpleNamespace(
                finish_reason="STOP",
                content=SimpleNamespace(parts=[SimpleNamespace(text=None, thought=False, function_call=SimpleNamespace(id="call_g1", name="get_site", args={"site_id": "PK001"}))]),
            )
        ]
    )
    provider = GeminiProvider(model="gemini-3.5-flash-lite", client=fake, thinking_level="low")
    resp = provider.complete(
        system_prompt="You are a geologist.",
        messages=[
            {"role": "user", "content": "Tell me about Reko Diq"},
            {"role": "assistant_tool_calls", "text": "", "raw_content": signed_turn, "tool_calls": [{"id": "call_prev", "name": "get_site", "arguments": {}}]},
            {"role": "tool_results", "results": [{"tool_call_id": "call_prev", "provider_call_id": "call_prev", "name": "get_site", "content": '{"id": "PK001"}', "is_error": False}]},
        ],
        tools=[TOOL_DEF],
        max_tokens=500,
        timeout_seconds=15.0,
        tool_choice="none",
    )
    assert resp.stop_reason == "tool_use"
    assert resp.tool_calls[0].id == "call_g1" and resp.tool_calls[0].provider_id == "call_g1"
    assert resp.model == "gemini-3.5-flash-lite"

    kwargs = fake.models.generate_content.call_args.kwargs
    assert kwargs["model"] == "gemini-3.5-flash-lite"
    config = kwargs["config"]
    assert config.max_output_tokens == 500
    assert config.automatic_function_calling.disable is True
    assert config.tool_config.function_calling_config.mode.name == "NONE"
    assert config.thinking_config.thinking_level.name == "LOW"
    contents = kwargs["contents"]
    assert len(contents) == 3
    assert contents[1] is signed_turn  # signed model turn replayed untouched
    fr = contents[2].parts[0].function_response
    assert fr.id == "call_prev" and fr.name == "get_site" and fr.response == {"id": "PK001"}

    fake.models.generate_content.side_effect = TimeoutError("timed out")
    with pytest.raises(LLMProviderError, match="timed out"):
        provider.complete(system_prompt="s", messages=[{"role": "user", "content": "hi"}], tools=[], max_tokens=10, timeout_seconds=1.0)


def test_gemini_provider_synthesises_ids_and_reports_truncation():
    fake = MagicMock()
    fake.models.generate_content.return_value = SimpleNamespace(
        candidates=[SimpleNamespace(finish_reason="STOP", content=SimpleNamespace(parts=[
            SimpleNamespace(text=None, thought=False, function_call=SimpleNamespace(id=None, name="search_sites", args={"query": "reko"})),
        ]))]
    )
    provider = GeminiProvider(model="gemini-2.5-flash", client=fake, thinking_level="low")
    resp = provider.complete(system_prompt="s", messages=[{"role": "user", "content": "hi"}], tools=[TOOL_DEF], max_tokens=10, timeout_seconds=5.0)
    assert resp.tool_calls[0].id == "gemini_call_1" and resp.tool_calls[0].provider_id is None
    assert fake.models.generate_content.call_args.kwargs["config"].thinking_config is None  # not a 3.x model

    fake.models.generate_content.return_value = SimpleNamespace(
        candidates=[SimpleNamespace(finish_reason="MAX_TOKENS", content=SimpleNamespace(parts=[]))]
    )
    with pytest.raises(LLMProviderError, match="truncated"):
        provider.complete(system_prompt="s", messages=[{"role": "user", "content": "hi"}], tools=[], max_tokens=10, timeout_seconds=5.0)
