from kosmora_assistant.brain import Brain
from kosmora_assistant.config import Config
from kosmora_assistant.providers import (AnthropicProvider, OpenAICompatibleProvider, PROVIDERS, Reply, ToolCall,
                                      make_provider, provider_list)
from kosmora_assistant.tools import ToolResult
from types import SimpleNamespace as NS


class FakeProvider:
    info = PROVIDERS["anthropic"]

    def __init__(self, replies):
        self.replies = list(replies)
        self.calls = []

    def chat(self, system, messages, tools, max_tokens, model, web_search=False):
        self.calls.append({"system": system, "messages": list(messages), "tools": tools, "web": web_search, "model": model})
        return self.replies.pop(0)


class FakeExecutor:
    def __init__(self):
        self.calls = []

    def run(self, name, args):
        self.calls.append((name, args))
        return ToolResult("Volume aggiornato.")


def test_simple_answer_with_profile():
    p = FakeProvider([Reply("Ciao Marco.")])
    brain = Brain(Config(), FakeExecutor(), provider=p, profile_loader=lambda: "# Marco\nPreferisce risposte brevi.")
    assert brain.handle("ciao") == "Ciao Marco."
    assert "<profilo_utente>" in p.calls[0]["system"] and "Marco" in p.calls[0]["system"]
    assert p.calls[0]["web"] is True and p.calls[0]["model"] == Config().model


def test_tool_loop_neutral_format():
    p = FakeProvider([
        Reply("Abbasso il volume.", [ToolCall("t1", "set_volume", {"percent": 30})], "tool"),
        Reply("Fatto, volume al trenta per cento."),
    ])
    ex = FakeExecutor()
    brain = Brain(Config(), ex, provider=p, profile_loader=lambda: "")
    assert brain.handle("abbassa il volume") == "Fatto, volume al trenta per cento."
    assert ex.calls == [("set_volume", {"percent": 30})]
    last = p.calls[1]["messages"][-1]
    assert last == {"role": "tool", "results": [{"id": "t1", "content": "Volume aggiornato.", "is_error": False}]}
    assert "<profilo_utente>" not in p.calls[0]["system"]


def test_history_is_text_only():
    p = FakeProvider([Reply("Sono le dieci."), Reply("Prego!")])
    brain = Brain(Config(web_search=False), FakeExecutor(), provider=p, profile_loader=lambda: "")
    brain.handle("che ore sono")
    brain.handle("grazie")
    msgs = p.calls[1]["messages"]
    assert [m["role"] for m in msgs] == ["user", "assistant", "user"]
    assert msgs[1] == {"role": "assistant", "text": "Sono le dieci."}
    assert p.calls[1]["web"] is False


def test_anthropic_adapter():
    created = {}

    class Msgs:
        def create(self, **kw):
            created.update(kw)
            return NS(stop_reason="tool_use", content=[NS(type="text", text="Apro."),
                                                       NS(type="tool_use", id="tu", name="open_url", input={"url": "https://x.it"})])
    prov = AnthropicProvider(client=NS(messages=Msgs()))
    r = prov.chat("sys", [{"role": "user", "text": "apri"},
                          {"role": "tool", "results": [{"id": "a", "content": "ok", "is_error": False}]}],
                  [{"name": "open_url", "description": "d", "input_schema": {"type": "object"}}], 100, "m", web_search=True)
    assert r.stop == "tool" and r.tool_calls[0].input == {"url": "https://x.it"}
    assert created["messages"][1]["content"][0]["type"] == "tool_result"
    assert created["tools"][-1]["name"] == "web_search"


def test_openai_adapter():
    created = {}

    class Comp:
        def create(self, **kw):
            created.update(kw)
            call = NS(id="c1", function=NS(name="set_volume", arguments='{"percent": 20}'))
            return NS(choices=[NS(message=NS(content=None, tool_calls=[call]))])
    prov = OpenAICompatibleProvider(PROVIDERS["deepseek"], client=NS(chat=NS(completions=Comp())))
    r = prov.chat("sys", [{"role": "user", "text": "piano"},
                          {"role": "assistant", "text": "", "tool_calls": [ToolCall("c0", "x", {})]},
                          {"role": "tool", "results": [{"id": "c0", "content": "ok"}]}],
                  [{"name": "set_volume", "description": "d", "input_schema": {"type": "object"}}], 100, "deepseek-chat")
    assert r.stop == "tool" and r.tool_calls[0].input == {"percent": 20}
    assert created["messages"][0] == {"role": "system", "content": "sys"}
    assert created["messages"][2]["tool_calls"][0]["function"]["name"] == "x"
    assert created["messages"][3] == {"role": "tool", "tool_call_id": "c0", "content": "ok"}
    assert created["tools"][0]["function"]["parameters"] == {"type": "object"}


def test_registry():
    ids = [p["id"] for p in provider_list()]
    assert ids[0] == "anthropic" and {"openai", "deepseek", "gemini", "ollama"} <= set(ids)
    assert [p["id"] for p in provider_list() if p["available"]] == ["anthropic"]
    assert isinstance(make_provider("ollama"), OpenAICompatibleProvider)
