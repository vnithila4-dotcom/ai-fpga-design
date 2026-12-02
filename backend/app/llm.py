"""OpenAI-compatible chat client with tool calling (works with Groq, OpenAI, OpenRouter, Ollama, Anthropic's compat endpoint...)."""
from __future__ import annotations

import json
import re
import time
from typing import Any, Protocol

import httpx

from .config import settings


class LLMError(RuntimeError):
    pass


class LLM(Protocol):
    def chat(self, messages: list[dict], tools: list[dict]) -> dict: ...


class OpenAICompatLLM:
    def __init__(self, base_url: str | None = None, api_key: str | None = None, model: str | None = None):
        self.base_url = (base_url or settings.ai_base_url).rstrip("/")
        self.api_key = api_key if api_key is not None else settings.ai_api_key
        self.model = model or settings.ai_model

    def chat(self, messages: list[dict], tools: list[dict]) -> dict:
        if not self.api_key:
            raise LLMError("AI provider is not configured. Set AI_API_KEY (and optionally AI_BASE_URL, AI_MODEL) in backend/.env.")
        body: dict[str, Any] = {"model": self.model, "messages": messages, "temperature": 0.2}
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
        for attempt in range(5):
            try:
                r = httpx.post(f"{self.base_url}/chat/completions", json=body, headers={"Authorization": f"Bearer {self.api_key}"}, timeout=120)
            except httpx.HTTPError as e:
                raise LLMError(f"Could not reach AI provider: {e}") from e
            if r.status_code == 429 and attempt < 4:   # rate limited: wait as long as the provider asks, then retry
                m = re.search(r"try again in ([\d.]+)s", r.text)
                time.sleep(min(float(m.group(1)) + 1 if m else 5 * (attempt + 1), 45))
                continue
            break
        if r.status_code >= 400:
            raise LLMError(f"AI provider error {r.status_code}: {r.text[:500]}")
        try:
            msg = r.json()["choices"][0]["message"]
        except (KeyError, IndexError, ValueError) as e:
            raise LLMError(f"Malformed provider response: {r.text[:300]}") from e
        calls = []
        for tc in msg.get("tool_calls") or []:
            try:
                args = json.loads(tc["function"].get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {"_parse_error": tc["function"].get("arguments")}
            calls.append({"id": tc.get("id") or f"call_{len(calls)}", "name": tc["function"]["name"], "arguments": args})
        return {"content": msg.get("content") or "", "tool_calls": calls}
