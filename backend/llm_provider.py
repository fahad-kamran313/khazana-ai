from abc import ABC, abstractmethod
from dataclasses import dataclass, field
import json
import os
import time
from typing import Any

import anthropic
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types

from database import settings

DEFAULT_LLM_PROVIDER = "gemini"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
DEFAULT_ANTHROPIC_MODEL = "claude-3-5-haiku-latest"
DEFAULT_MAX_TOKENS = 800
DEFAULT_TIMEOUT_SECONDS = 25.0


class LLMProviderError(RuntimeError):
    """Raised when the configured LLM provider is unavailable, misconfigured, or times out."""


@dataclass(frozen=True)
class ToolCall:
    """Provider-independent representation of a tool invocation requested by an LLM."""

    id: str
    name: str
    arguments: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class LLMResponse:
    """Provider-independent normalized response from a single LLM turn."""

    text: str
    tool_calls: list[ToolCall] = field(default_factory=list)
    stop_reason: str = "end_turn"
    raw_content: Any = None


def get_llm_setting(key: str, default: str | None = None) -> str | None:
    """Read an LLM configuration setting from backend/.env or environment without logging it."""
    value = settings.get(key) or os.environ.get(key)
    if value is None:
        return default
    cleaned = str(value).strip()
    return cleaned or default


def get_llm_int_setting(key: str, default: int, *, minimum: int = 1, maximum: int = 10000) -> int:
    raw = get_llm_setting(key)
    if raw is None:
        return default
    try:
        parsed = int(raw)
    except ValueError:
        return default
    return max(minimum, min(maximum, parsed))


def get_llm_float_setting(
    key: str, default: float, *, minimum: float = 1.0, maximum: float = 120.0
) -> float:
    raw = get_llm_setting(key)
    if raw is None:
        return default
    try:
        parsed = float(raw)
    except ValueError:
        return default
    return max(minimum, min(maximum, parsed))


class LLMProvider(ABC):
    """Provider-independent interface for chat completions with tool calling."""

    @abstractmethod
    def complete(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        max_tokens: int,
        timeout_seconds: float,
    ) -> LLMResponse:
        """Execute one model turn and return normalized text and/or tool calls."""


def _to_anthropic_tools(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    converted = []
    for tool in tools:
        converted.append(
            {
                "name": tool["name"],
                "description": tool["description"],
                "input_schema": tool["parameters"],
            }
        )
    return converted


def _to_anthropic_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Translate provider-agnostic conversation items into Anthropic Messages API format."""
    converted: list[dict[str, Any]] = []
    for msg in messages:
        role = msg["role"]
        if role in ("user", "assistant") and isinstance(msg.get("content"), str):
            converted.append({"role": role, "content": msg["content"]})
        elif role == "assistant_tool_calls":
            blocks: list[dict[str, Any]] = []
            if msg.get("text"):
                blocks.append({"type": "text", "text": msg["text"]})
            for call in msg.get("tool_calls", []):
                blocks.append(
                    {
                        "type": "tool_use",
                        "id": call["id"],
                        "name": call["name"],
                        "input": call.get("arguments") or {},
                    }
                )
            converted.append({"role": "assistant", "content": blocks})
        elif role == "tool_results":
            blocks = []
            for item in msg.get("results", []):
                blocks.append(
                    {
                        "type": "tool_result",
                        "tool_use_id": item["tool_call_id"],
                        "content": item["content"],
                        "is_error": bool(item.get("is_error", False)),
                    }
                )
            converted.append({"role": "user", "content": blocks})
    return converted


class AnthropicProvider(LLMProvider):
    """Claude provider backed by the official Anthropic Python SDK."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        client: Any | None = None,
    ):
        self._api_key = api_key if api_key is not None else get_llm_setting("ANTHROPIC_API_KEY")
        self._model = (
            model
            or get_llm_setting("LLM_MODEL")
            or get_llm_setting("ANTHROPIC_MODEL")
            or DEFAULT_ANTHROPIC_MODEL
        )
        self._client = client

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        if not self._api_key:
            raise LLMProviderError(
                "AI provider is not configured. Set ANTHROPIC_API_KEY in backend/.env."
            )
        self._client = anthropic.Anthropic(api_key=self._api_key)
        return self._client

    def complete(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        max_tokens: int,
        timeout_seconds: float,
    ) -> LLMResponse:
        client = self._get_client()
        kwargs: dict[str, Any] = {
            "model": self._model,
            "max_tokens": max_tokens,
            "system": system_prompt,
            "messages": _to_anthropic_messages(messages),
            "timeout": timeout_seconds,
        }
        if tools:
            kwargs["tools"] = _to_anthropic_tools(tools)

        try:
            response = client.messages.create(**kwargs)
        except anthropic.APITimeoutError as exc:
            raise LLMProviderError("AI provider timed out while generating a response.") from exc
        except anthropic.RateLimitError as exc:
            raise LLMProviderError("AI provider is currently rate limited. Try again shortly.") from exc
        except anthropic.AuthenticationError as exc:
            raise LLMProviderError("AI provider authentication failed.") from exc
        except anthropic.APIError as exc:
            raise LLMProviderError(
                f"AI provider request failed ({type(exc).__name__})."
            ) from exc
        except Exception as exc:
            raise LLMProviderError(
                f"AI provider error ({type(exc).__name__})."
            ) from exc

        text_parts: list[str] = []
        tool_calls: list[ToolCall] = []
        for block in getattr(response, "content", []) or []:
            block_type = getattr(block, "type", None)
            if block_type == "text":
                text = getattr(block, "text", "")
                if text:
                    text_parts.append(text)
            elif block_type == "tool_use":
                raw_input = getattr(block, "input", None)
                tool_calls.append(
                    ToolCall(
                        id=str(getattr(block, "id", "")),
                        name=str(getattr(block, "name", "")),
                        arguments=raw_input if isinstance(raw_input, dict) else {},
                    )
                )

        return LLMResponse(
            text="\n".join(text_parts).strip(),
            tool_calls=tool_calls,
            stop_reason=str(getattr(response, "stop_reason", "end_turn") or "end_turn"),
        )


def _to_gemini_tools(tools: list[dict[str, Any]]) -> list[genai_types.Tool]:
    declarations = [
        genai_types.FunctionDeclaration(
            name=tool["name"],
            description=tool["description"],
            parameters_json_schema=tool["parameters"],
        )
        for tool in tools
    ]
    return [genai_types.Tool(function_declarations=declarations)]


def _to_gemini_contents(
    messages: list[dict[str, Any]],
    *,
    has_tools: bool = True,
) -> list[genai_types.Content]:
    """Translate provider-agnostic conversation items into Gemini Content objects."""
    converted: list[genai_types.Content] = []
    for msg in messages:
        role = msg["role"]
        if role == "user" and isinstance(msg.get("content"), str):
            converted.append(
                genai_types.Content(
                    role="user",
                    parts=[genai_types.Part.from_text(text=msg["content"])],
                )
            )
        elif role == "assistant" and isinstance(msg.get("content"), str):
            converted.append(
                genai_types.Content(
                    role="model",
                    parts=[genai_types.Part.from_text(text=msg["content"])],
                )
            )
        elif role == "assistant_tool_calls":
            if not has_tools:
                names = ", ".join(c.get("name", "tool") for c in msg.get("tool_calls", []))
                converted.append(
                    genai_types.Content(
                        role="model",
                        parts=[genai_types.Part.from_text(text=f"Called tools: {names}")],
                    )
                )
                continue
            if isinstance(msg.get("raw_content"), genai_types.Content):
                converted.append(msg["raw_content"])
                continue
            parts: list[genai_types.Part] = []
            if msg.get("text"):
                parts.append(genai_types.Part.from_text(text=msg["text"]))
            for call in msg.get("tool_calls", []):
                parts.append(
                    genai_types.Part.from_function_call(
                        name=call["name"],
                        args=call.get("arguments") or {},
                    )
                )
            converted.append(genai_types.Content(role="model", parts=parts))
        elif role == "tool_results":
            if not has_tools:
                summary_lines = [
                    f"[{item.get('name', 'tool')}]: {item.get('content', '')}"
                    for item in msg.get("results", [])
                ]
                converted.append(
                    genai_types.Content(
                        role="user",
                        parts=[
                            genai_types.Part.from_text(
                                text="Tool outputs (synthesize final plain-text answer now):\n"
                                + "\n".join(summary_lines)
                            )
                        ],
                    )
                )
                continue
            parts = []
            for item in msg.get("results", []):
                raw_content = item.get("content", "{}")
                try:
                    parsed = json.loads(raw_content) if isinstance(raw_content, str) else raw_content
                    if not isinstance(parsed, dict):
                        parsed = {"result": parsed}
                except json.JSONDecodeError:
                    parsed = {"result": str(raw_content)}
                parts.append(
                    genai_types.Part.from_function_response(
                        name=str(item.get("name") or item.get("tool_call_id") or "tool"),
                        response=parsed,
                    )
                )
            converted.append(genai_types.Content(role="user", parts=parts))
    return converted


class GeminiProvider(LLMProvider):
    """Google Gemini provider backed by the official google-genai Python SDK (free tier friendly)."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        client: Any | None = None,
    ):
        self._api_key = (
            api_key
            if api_key is not None
            else (get_llm_setting("GEMINI_API_KEY") or get_llm_setting("GOOGLE_API_KEY"))
        )
        self._model = (
            model
            or get_llm_setting("LLM_MODEL")
            or get_llm_setting("GEMINI_MODEL")
            or DEFAULT_GEMINI_MODEL
        )
        self._client = client

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        if not self._api_key:
            raise LLMProviderError(
                "AI provider is not configured. Set GEMINI_API_KEY in backend/.env."
            )
        self._client = genai.Client(api_key=self._api_key)
        return self._client

    def complete(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        max_tokens: int,
        timeout_seconds: float,
    ) -> LLMResponse:
        client = self._get_client()
        config_kwargs: dict[str, Any] = {
            "system_instruction": system_prompt,
            "max_output_tokens": max_tokens,
            "http_options": genai_types.HttpOptions(timeout=int(timeout_seconds * 1000)),
        }
        if tools:
            config_kwargs["tools"] = _to_gemini_tools(tools)

        response = None
        last_api_error: Exception | None = None
        for attempt in range(2):
            try:
                response = client.models.generate_content(
                    model=self._model,
                    contents=_to_gemini_contents(messages, has_tools=bool(tools)),
                    config=genai_types.GenerateContentConfig(**config_kwargs),
                )
                break
            except genai_errors.APIError as exc:
                status = getattr(exc, "code", None)
                if status in (500, 502, 503, 504) and attempt == 0 and timeout_seconds > 4.0:
                    last_api_error = exc
                    time.sleep(1.5)
                    continue
                if status == 429:
                    raise LLMProviderError(
                        "AI provider is currently rate limited. Try again shortly."
                    ) from exc
                if status in (401, 403):
                    raise LLMProviderError("AI provider authentication failed.") from exc
                raise LLMProviderError(
                    f"AI provider request failed ({type(exc).__name__})."
                ) from exc
            except TimeoutError as exc:
                raise LLMProviderError(
                    "AI provider timed out while generating a response."
                ) from exc
            except Exception as exc:
                raise LLMProviderError(
                    f"AI provider error ({type(exc).__name__})."
                ) from exc

        if response is None:
            raise LLMProviderError(
                f"AI provider request failed ({type(last_api_error).__name__})."
            ) from last_api_error

        text_parts: list[str] = []
        tool_calls: list[ToolCall] = []

        candidates = getattr(response, "candidates", None) or []
        raw_model_content = None
        parts = []
        if candidates and getattr(candidates[0], "content", None):
            raw_model_content = candidates[0].content
            parts = getattr(raw_model_content, "parts", None) or []

        for idx, part in enumerate(parts):
            fn_call = getattr(part, "function_call", None)
            if fn_call is not None:
                raw_args = getattr(fn_call, "args", None)
                args_dict = dict(raw_args) if isinstance(raw_args, dict) else {}
                call_id = str(getattr(fn_call, "id", None) or f"gemini_call_{idx + 1}")
                tool_calls.append(
                    ToolCall(
                        id=call_id,
                        name=str(getattr(fn_call, "name", "")),
                        arguments=args_dict,
                    )
                )
            elif getattr(part, "text", None):
                text_parts.append(str(part.text))

        if not text_parts and not tool_calls:
            fallback_text = getattr(response, "text", None)
            if isinstance(fallback_text, str) and fallback_text.strip():
                text_parts.append(fallback_text.strip())

        stop_reason = "tool_use" if tool_calls else "end_turn"
        return LLMResponse(
            text="\n".join(text_parts).strip(),
            tool_calls=tool_calls,
            stop_reason=stop_reason,
            raw_content=raw_model_content,
        )


def get_llm_provider() -> LLMProvider:
    """Instantiate the configured LLM provider (provider-agnostic factory)."""
    provider_name = (
        get_llm_setting("LLM_PROVIDER", DEFAULT_LLM_PROVIDER) or DEFAULT_LLM_PROVIDER
    ).lower()
    if provider_name == "gemini":
        return GeminiProvider()
    if provider_name == "anthropic":
        return AnthropicProvider()
    raise LLMProviderError(f"Unsupported LLM_PROVIDER: {provider_name}")
