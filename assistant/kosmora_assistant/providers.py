"""Livello provider: Kosmora parla con qualunque AI attraverso un'unica interfaccia.

Formato neutro dei messaggi (usato da Brain e dagli agenti):
  {"role": "user", "text": "..."}
  {"role": "assistant", "text": "...", "tool_calls": [ToolCall...], "raw": <messaggio nel formato del provider>}
  {"role": "tool", "results": [{"id": ..., "content": "...", "is_error": False}]}

Strumenti in formato neutro: {"name", "description", "input_schema"} (JSON Schema).
Ogni adattatore converte da e verso il formato del proprio provider.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field


@dataclass
class ToolCall:
    id: str
    name: str
    input: dict


@dataclass
class Reply:
    text: str
    tool_calls: list[ToolCall] = field(default_factory=list)
    stop: str = "end"          # "end" | "tool" | "continue" (es. ricerca web ancora in corso)
    raw: object = None         # messaggio dell'assistente nel formato del provider


@dataclass(frozen=True)
class ProviderInfo:
    id: str
    name: str
    company: str
    default_model: str
    key_env: str | None        # variabile d'ambiente della chiave (None = nessuna chiave)
    data_note: str             # dove vanno i dati: mostrato all'utente quando sceglie
    available: bool            # False = mostrato come "in arrivo"
    base_url: str | None = None
    web_search: bool = False


PROVIDERS: dict[str, ProviderInfo] = {
    p.id: p
    for p in [
        ProviderInfo("anthropic", "Claude", "Anthropic", "claude-haiku-5-5", "ANTHROPIC_API_KEY",
                     "Le richieste vanno ai server di Anthropic (Stati Uniti).", True, web_search=True),
        ProviderInfo("openai", "ChatGPT", "OpenAI", "gpt-5-mini", "OPENAI_API_KEY",
                     "Le richieste vanno ai server di OpenAI (Stati Uniti).", False),
        ProviderInfo("deepseek", "DeepSeek", "DeepSeek", "deepseek-chat", "DEEPSEEK_API_KEY",
                     "Le richieste vanno ai server di DeepSeek; secondo la sua informativa i dati sono conservati in Cina.",
                     False, base_url="https://api.deepseek.com"),
        ProviderInfo("gemini", "Gemini", "Google", "gemini-2.5-flash", "GEMINI_API_KEY",
                     "Le richieste vanno ai server di Google.", False,
                     base_url="https://generativelanguage.googleapis.com/v1beta/openai/"),
        ProviderInfo("ollama", "Modello locale", "Ollama", "llama3.2", None,
                     "Tutto resta su questo computer (serve un PC potente).", False,
                     base_url="http://localhost:11434/v1"),
    ]
}


def provider_list() -> list[dict]:
    return [
        {"id": p.id, "name": p.name, "company": p.company, "dataNote": p.data_note,
         "available": p.available, "needsKey": p.key_env is not None, "defaultModel": p.default_model}
        for p in PROVIDERS.values()
    ]


class Provider:
    info: ProviderInfo

    def chat(self, system: str, messages: list[dict], tools: list[dict], max_tokens: int,
             model: str, web_search: bool = False) -> Reply:
        raise NotImplementedError


# ---------------------------------------------------------------------- Anthropic (Claude)
class AnthropicProvider(Provider):
    def __init__(self, client=None):
        self.info = PROVIDERS["anthropic"]
        self._client = client

    @property
    def client(self):
        if self._client is None:
            import anthropic

            self._client = anthropic.Anthropic()
        return self._client

    @staticmethod
    def _convert(messages: list[dict]) -> list[dict]:
        out = []
        for m in messages:
            if m["role"] == "user":
                out.append({"role": "user", "content": m["text"]})
            elif m["role"] == "assistant":
                out.append({"role": "assistant", "content": m.get("raw") or m.get("text") or ""})
            elif m["role"] == "tool":
                out.append({"role": "user", "content": [
                    {"type": "tool_result", "tool_use_id": r["id"], "content": r["content"],
                     "is_error": bool(r.get("is_error"))} for r in m["results"]]})
        return out

    def chat(self, system, messages, tools, max_tokens, model, web_search=False):
        api_tools = list(tools)
        if web_search:
            api_tools.append({"type": "web_search_20250305", "name": "web_search", "max_uses": 3})
        kwargs = {"model": model, "max_tokens": max_tokens, "system": system, "messages": self._convert(messages)}
        if api_tools:
            kwargs["tools"] = api_tools
        resp = self.client.messages.create(**kwargs)
        text = "".join(b.text for b in resp.content if b.type == "text").strip()
        calls = [ToolCall(b.id, b.name, b.input) for b in resp.content if b.type == "tool_use"]
        stop = {"tool_use": "tool", "pause_turn": "continue"}.get(resp.stop_reason, "end")
        return Reply(text, calls, stop, raw=resp.content)


# ---------------------------------------------------------------------- API compatibili OpenAI
class OpenAICompatibleProvider(Provider):
    """OpenAI, DeepSeek, Gemini (endpoint compatibile) e Ollama usano lo stesso formato."""

    def __init__(self, info: ProviderInfo, client=None):
        self.info = info
        self._client = client

    @property
    def client(self):
        if self._client is None:
            import openai

            key = os.environ.get(self.info.key_env) if self.info.key_env else "ollama"
            self._client = openai.OpenAI(api_key=key, base_url=self.info.base_url)
        return self._client

    @staticmethod
    def _convert(system: str, messages: list[dict]) -> list[dict]:
        out = [{"role": "system", "content": system}]
        for m in messages:
            if m["role"] == "user":
                out.append({"role": "user", "content": m["text"]})
            elif m["role"] == "assistant":
                msg = {"role": "assistant", "content": m.get("text") or None}
                if m.get("tool_calls"):
                    msg["tool_calls"] = [
                        {"id": c.id, "type": "function", "function": {"name": c.name, "arguments": json.dumps(c.input)}}
                        for c in m["tool_calls"]]
                out.append(msg)
            elif m["role"] == "tool":
                out += [{"role": "tool", "tool_call_id": r["id"], "content": r["content"]} for r in m["results"]]
        return out

    def chat(self, system, messages, tools, max_tokens, model, web_search=False):
        # OpenAI usa max_completion_tokens; gli altri endpoint compatibili ancora max_tokens
        limit = "max_completion_tokens" if self.info.id == "openai" else "max_tokens"
        kwargs = {"model": model, limit: max_tokens, "messages": self._convert(system, messages)}
        if tools:
            kwargs["tools"] = [{"type": "function", "function": {
                "name": t["name"], "description": t["description"], "parameters": t["input_schema"]}} for t in tools]
        resp = self.client.chat.completions.create(**kwargs)
        msg = resp.choices[0].message
        calls = []
        for c in msg.tool_calls or []:
            try:
                args = json.loads(c.function.arguments or "{}")
            except ValueError:
                args = {}
            calls.append(ToolCall(c.id, c.function.name, args))
        return Reply((msg.content or "").strip(), calls, "tool" if calls else "end", raw=msg)


def make_provider(provider_id: str, client=None) -> Provider:
    if provider_id not in PROVIDERS:
        raise ValueError(f"Provider sconosciuto: {provider_id}")
    if provider_id == "anthropic":
        return AnthropicProvider(client)
    return OpenAICompatibleProvider(PROVIDERS[provider_id], client)


def key_env(provider_id: str) -> str | None:
    return PROVIDERS[provider_id].key_env if provider_id in PROVIDERS else None
