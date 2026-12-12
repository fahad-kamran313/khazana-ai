"""Provider-independent LLM access with tool calling (Gemini and Anthropic).

Design notes (verified against the Gemini docs, Dec 2026):

* Gemini 3.x requires the ``thought_signature`` on the first function-call part of every
  step to be echoed back. The safe way is to append the model's own ``Content`` object to
  the history, which this module does via ``raw_content``.
* Every function response must carry the ``id`` of the function call it answers (when the
  model supplied one), the same ``name``, and there must be exactly one response per call,
  in call order. Mismatches make generateContent return an empty reply.
* The final synthesis step keeps the tool declarations but sets ``tool_config`` mode
  ``NONE`` so the model must answer in text and the signed history stays valid.
* ``thinking_level`` (not ``thinking_budget``) controls reasoning depth on Gemini 3.x.
"""

from __future__ import annotations

import json
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Literal

import anthropic
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types

from config import get_float_setting, get_int_setting, get_setting

DEFAULT_LLM_PROVIDER = "gemini"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
DEFAULT_GEMINI_THINKING_LEVEL = "low"
DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5"
DEFAULT_MAX_TOKENS = 1024
DEFAULT_TIMEOUT_SECONDS = 50.0

ToolChoice = Literal["auto", "none"]

# Backwards-compatible aliases used by chat_service and tests.
get_llm_setting = get_setting
get_llm_int_setting = get_int_setting
get_llm_float_setting = get_float_setting


class LLMProviderError(RuntimeError):
    """Raised when the configured LLM provider is unavailable, misconfigured, or times out."""


@dataclass(frozen=True)
class ToolCall:
    """A tool invocation requested by the model.

    ``id`` is always set (synthesised when the provider gave none) so results can be
    matched locally. ``provider_id`` is the id exactly as the provider returned it, or
    ``None``; only that value is echoed back to the provider.
    """

    id: str
    name: str
    arguments: dict[str, Any] = field(default_factory=dict)
    provider_id: str | None = None


@dataclass(frozen=True)
class LLMResponse:
    """Normalised result of one model turn."""

    text: str
    tool_calls: list[ToolCall] = field(default_factory=list)
    stop_reason: str = "end_turn"
    raw_content: Any = None
    model: str | None = None


class LLMProvider(ABC):
    """Interface implemented by every provider adapter."""

    model_name: str = ""

    @abstractmethod
    def complete(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        max_tokens: int,
        timeout_seconds: float,
        tool_choice: ToolChoice = "auto",
    ) -> LLMResponse:
        """Run one model turn and return text and/or tool calls."""


# --------------------------------------------------------------------------------------
# Anthropic
# --------------------------------------------------------------------------------------


def _to_anthropic_tools(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "name": tool["name"],
            "description": tool["description"],
            "input_schema": tool["parameters"],
        }
        for tool in tools
    ]


def _to_anthropic_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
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
            blocks = [
                {
                    "type": "tool_result",
                    "tool_use_id": item["tool_call_id"],
                    "content": item["content"],
                    "is_error": bool(item.get("is_error", False)),
                }
                for item in msg.get("results", [])
            ]
            converted.append({"role": "user", "content": blocks})
    return converted


class AnthropicProvider(LLMProvider):
    """Claude via the official Anthropic SDK."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        client: Any | None = None,
    ):
        self._api_key = api_key if api_key is not None else get_setting("ANTHROPIC_API_KEY")
        self.model_name = (
            model
            or get_setting("LLM_MODEL")
            or get_setting("ANTHROPIC_MODEL")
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
        tool_choice: ToolChoice = "auto",
    ) -> LLMResponse:
        client = self._get_client()
        kwargs: dict[str, Any] = {
            "model": self.model_name,
            "max_tokens": max_tokens,
            "system": system_prompt,
            "messages": _to_anthropic_messages(messages),
            "timeout": timeout_seconds,
        }
        if tools:
            kwargs["tools"] = _to_anthropic_tools(tools)
            kwargs["tool_choice"] = {"type": "none" if tool_choice == "none" else "auto"}

        try:
            response = client.messages.create(**kwargs)
        except anthropic.APITimeoutError as exc:
            raise LLMProviderError("AI provider timed out while generating a response.") from exc
        except anthropic.RateLimitError as exc:
            raise LLMProviderError(
                "AI provider is currently rate limited. Try again shortly."
            ) from exc
        except anthropic.AuthenticationError as exc:
            raise LLMProviderError("AI provider authentication failed.") from exc
        except anthropic.APIError as exc:
            raise LLMProviderError(f"AI provider request failed ({type(exc).__name__}).") from exc
        except Exception as exc:  # noqa: BLE001
            raise LLMProviderError(f"AI provider error ({type(exc).__name__}).") from exc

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
                block_id = str(getattr(block, "id", "") or "")
                tool_calls.append(
                    ToolCall(
                        id=block_id or f"call_{len(tool_calls) + 1}",
                        name=str(getattr(block, "name", "")),
                        arguments=raw_input if isinstance(raw_input, dict) else {},
                        provider_id=block_id or None,
                    )
                )

        return LLMResponse(
            text="\n".join(text_parts).strip(),
            tool_calls=tool_calls,
            stop_reason=str(getattr(response, "stop_reason", "end_turn") or "end_turn"),
            model=self.model_name,
        )


# --------------------------------------------------------------------------------------
# Gemini
# --------------------------------------------------------------------------------------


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


def _parse_tool_result(raw_content: Any) -> dict[str, Any]:
    try:
        parsed = json.loads(raw_content) if isinstance(raw_content, str) else raw_content
    except json.JSONDecodeError:
        return {"result": str(raw_content)}
    if isinstance(parsed, dict):
        return parsed
    return {"result": parsed}


def _to_gemini_contents(messages: list[dict[str, Any]]) -> list[genai_types.Content]:
    """Translate the provider-agnostic conversation into Gemini ``Content`` objects.

    Assistant turns that contained function calls are replayed from ``raw_content`` so the
    thought signatures Gemini 3.x requires are preserved exactly as received.
    """
    converted: list[genai_types.Content] = []
    for msg in messages:
        role = msg["role"]
        if role == "user" and isinstance(msg.get("content"), str):
            converted.append(
                genai_types.Content(
                    role="user", parts=[genai_types.Part.from_text(text=msg["content"])]
                )
            )
        elif role == "assistant" and isinstance(msg.get("content"), str):
            converted.append(
                genai_types.Content(
                    role="model", parts=[genai_types.Part.from_text(text=msg["content"])]
                )
            )
        elif role == "assistant_tool_calls":
            if isinstance(msg.get("raw_content"), genai_types.Content):
                converted.append(msg["raw_content"])
                continue
            # Fallback for history produced by another provider: rebuild without signatures.
            parts: list[genai_types.Part] = []
            if msg.get("text"):
                parts.append(genai_types.Part.from_text(text=msg["text"]))
            for call in msg.get("tool_calls", []):
                parts.append(
                    genai_types.Part.from_function_call(
                        name=call["name"], args=call.get("arguments") or {}
                    )
                )
            converted.append(genai_types.Content(role="model", parts=parts))
        elif role == "tool_results":
            parts = []
            for item in msg.get("results", []):
                kwargs: dict[str, Any] = {
                    "name": str(item.get("name") or "tool"),
                    "response": _parse_tool_result(item.get("content", "{}")),
                }
                if item.get("provider_call_id"):
                    kwargs["id"] = str(item["provider_call_id"])
                parts.append(genai_types.Part.from_function_response(**kwargs))
            converted.append(genai_types.Content(role="user", parts=parts))
    return converted


def _supports_thinking_level(model_name: str) -> bool:
    return model_name.startswith(("gemini-3", "gemini-4"))


class GeminiProvider(LLMProvider):
    """Google Gemini via the official google-genai SDK (generateContent)."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str | None = None,
        client: Any | None = None,
        thinking_level: str | None = None,
    ):
        self._api_key = (
            api_key
            if api_key is not None
            else (get_setting("GEMINI_API_KEY") or get_setting("GOOGLE_API_KEY"))
        )
        self.model_name = (
            model or get_setting("LLM_MODEL") or get_setting("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
        )
        level = (
            thinking_level
            or get_setting("GEMINI_THINKING_LEVEL", DEFAULT_GEMINI_THINKING_LEVEL)
            or DEFAULT_GEMINI_THINKING_LEVEL
        ).lower()
        self._thinking_level = level if level in ("minimal", "low", "medium", "high") else None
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

    def _build_config(
        self,
        *,
        system_prompt: str,
        tools: list[dict[str, Any]],
        max_tokens: int,
        timeout_seconds: float,
        tool_choice: ToolChoice,
    ) -> genai_types.GenerateContentConfig:
        config_kwargs: dict[str, Any] = {
            "system_instruction": system_prompt,
            "max_output_tokens": max_tokens,
            "http_options": genai_types.HttpOptions(timeout=int(timeout_seconds * 1000)),
            # This loop executes tools itself; never let the SDK run Python callables.
            "automatic_function_calling": genai_types.AutomaticFunctionCallingConfig(
                disable=True
            ),
        }
        if tools:
            config_kwargs["tools"] = _to_gemini_tools(tools)
            config_kwargs["tool_config"] = genai_types.ToolConfig(
                function_calling_config=genai_types.FunctionCallingConfig(
                    mode="NONE" if tool_choice == "none" else "AUTO"
                )
            )
        if self._thinking_level and _supports_thinking_level(self.model_name):
            config_kwargs["thinking_config"] = genai_types.ThinkingConfig(
                thinking_level=self._thinking_level
            )
        return genai_types.GenerateContentConfig(**config_kwargs)

    def complete(
        self,
        *,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        max_tokens: int,
        timeout_seconds: float,
        tool_choice: ToolChoice = "auto",
    ) -> LLMResponse:
        client = self._get_client()
        config = self._build_config(
            system_prompt=system_prompt,
            tools=tools,
            max_tokens=max_tokens,
            timeout_seconds=timeout_seconds,
            tool_choice=tool_choice,
        )
        contents = _to_gemini_contents(messages)

        response = None
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                response = client.models.generate_content(
                    model=self.model_name, contents=contents, config=config
                )
                break
            except genai_errors.APIError as exc:
                status = getattr(exc, "code", None)
                if status in (500, 502, 503, 504) and attempt == 0 and timeout_seconds > 4.0:
                    last_error = exc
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
            except Exception as exc:  # noqa: BLE001
                raise LLMProviderError(f"AI provider error ({type(exc).__name__}).") from exc

        if response is None:
            raise LLMProviderError(
                f"AI provider request failed ({type(last_error).__name__})."
            ) from last_error

        candidates = getattr(response, "candidates", None) or []
        raw_model_content = None
        parts: list[Any] = []
        finish_reason = None
        if candidates:
            finish_reason = getattr(candidates[0], "finish_reason", None)
            if getattr(candidates[0], "content", None):
                raw_model_content = candidates[0].content
                parts = getattr(raw_model_content, "parts", None) or []

        text_parts: list[str] = []
        tool_calls: list[ToolCall] = []
        for idx, part in enumerate(parts):
            fn_call = getattr(part, "function_call", None)
            if fn_call is not None:
                raw_args = getattr(fn_call, "args", None)
                provider_id = getattr(fn_call, "id", None)
                provider_id = str(provider_id) if provider_id else None
                tool_calls.append(
                    ToolCall(
                        id=provider_id or f"gemini_call_{idx + 1}",
                        name=str(getattr(fn_call, "name", "")),
                        arguments=dict(raw_args) if isinstance(raw_args, dict) else {},
                        provider_id=provider_id,
                    )
                )
            elif getattr(part, "text", None) and not getattr(part, "thought", False):
                text_parts.append(str(part.text))

        if not text_parts and not tool_calls:
            reason = str(finish_reason or "").upper()
            if "SAFETY" in reason or "BLOCK" in reason:
                raise LLMProviderError("AI provider blocked the response for safety reasons.")
            if "MAX_TOKENS" in reason:
                raise LLMProviderError(
                    "AI provider response was truncated. Increase LLM_MAX_TOKENS."
                )

        return LLMResponse(
            text="\n".join(text_parts).strip(),
            tool_calls=tool_calls,
            stop_reason="tool_use" if tool_calls else "end_turn",
            raw_content=raw_model_content,
            model=self.model_name,
        )


def get_llm_provider() -> LLMProvider:
    """Instantiate the provider named by ``LLM_PROVIDER`` (gemini by default)."""
    provider_name = (get_setting("LLM_PROVIDER", DEFAULT_LLM_PROVIDER) or DEFAULT_LLM_PROVIDER).lower()
    if provider_name == "gemini":
        return GeminiProvider()
    if provider_name == "anthropic":
        return AnthropicProvider()
    raise LLMProviderError(f"Unsupported LLM_PROVIDER: {provider_name}")


def llm_is_configured() -> bool:
    """True when an API key exists for the configured provider (used by /health)."""
    provider_name = (get_setting("LLM_PROVIDER", DEFAULT_LLM_PROVIDER) or DEFAULT_LLM_PROVIDER).lower()
    if provider_name == "gemini":
        return bool(get_setting("GEMINI_API_KEY") or get_setting("GOOGLE_API_KEY"))
    if provider_name == "anthropic":
        return bool(get_setting("ANTHROPIC_API_KEY"))
    return False
