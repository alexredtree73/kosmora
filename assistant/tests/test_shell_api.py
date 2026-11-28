import json
import socket
import threading
import time
from types import SimpleNamespace as NS

import pytest

from kosmora_assistant import config as cfgmod
from kosmora_assistant.ipc import Hub
from kosmora_shell import api as apimod
from kosmora_shell.api import Api, ApiError


@pytest.fixture
def api(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    ui = tmp_path / "ui"
    (ui / "apps" / "note").mkdir(parents=True)
    (ui / "apps" / "note" / "manifest.json").write_text(json.dumps({"name": "Note", "permissions": ["fs"]}))
    (ui / "apps" / "broken").mkdir()
    (ui / "apps" / "broken" / "manifest.json").write_text("{nope")
    confdir = tmp_path / "conf"
    monkeypatch.setattr(cfgmod, "CONFIG_FILE", confdir / "config.toml")
    monkeypatch.setattr(cfgmod, "SECRETS_FILE", confdir / "secrets.env")
    monkeypatch.setattr(cfgmod, "PROFILE_FILE", confdir / "utente.md")
    monkeypatch.setattr(apimod, "CONFIG_DIR", confdir)
    events = []
    a = Api(ui, home=home, emit=events.append, runner=lambda *a, **k: NS(stdout="", returncode=0))
    a.kv_file = confdir / "shell.json"
    a.events = events
    return a


def test_files_roundtrip(api):
    api.call("fs.write", {"path": "~/Note/idea.md", "text": "ciao"})
    assert api.call("fs.read", {"path": "Note/idea.md"}) == "ciao"
    names = [e["name"] for e in api.call("fs.list", {"path": "~/Note"})]
    assert names == ["idea.md"]
    api.call("fs.rename", {"path": "Note/idea.md", "to": "Note/piano.md"})
    api.call("fs.trash", {"path": "Note/piano.md"})
    assert api.call("fs.list", {"path": "Note"}) == []
    trash = api.home / ".local/share/Trash"
    assert (trash / "files" / "piano.md").exists()
    assert "Path=" in (trash / "info" / "piano.md.trashinfo").read_text()


def test_files_cannot_escape_home(api, tmp_path):
    (tmp_path / "segreto.txt").write_text("x")
    for bad in ("../segreto.txt", "~/../segreto.txt", str(tmp_path / "segreto.txt"), "/etc/passwd"):
        with pytest.raises(ApiError):
            api.call("fs.read", {"path": bad})
    with pytest.raises(ApiError):
        api.call("fs.trash", {"path": "~"})


def test_symlink_escape_blocked(api, tmp_path):
    (tmp_path / "fuori").mkdir()
    (api.home / "link").symlink_to(tmp_path / "fuori")
    with pytest.raises(ApiError):
        api.call("fs.write", {"path": "link/x.txt", "text": "no"})


def test_unknown_and_private_methods(api):
    for m in ("nope.x", "_resolve", "call", "_kv", "agents_approve", "system_power", "fs.list.x", "fs._resolve"):
        with pytest.raises(ApiError):
            api.call(m, {})


def test_apps_kv_notify(api):
    apps = api.call("apps.list", {})
    assert [a["id"] for a in apps] == ["note"]
    api.call("kv.set", {"key": "shell.prefs", "value": {"hue": 200}})
    assert api.call("kv.get", {"key": "shell.prefs"}) == {"hue": 200}
    api.call("system.notify", {"title": "T", "body": "B"})
    assert api.events == [{"type": "notify", "title": "T", "body": "B"}]


def test_config_and_setup(api, monkeypatch):
    monkeypatch.setattr(Api, "_check_key", staticmethod(lambda key, provider="anthropic": None))
    assert api.call("setup.status", {})["configured"] is False
    api.call("setup.saveKey", {"key": " sk-ant-x "})
    assert api.call("setup.status", {})["configured"] is True
    api.call("config.set", {"values": {"voice_pitch": 0.8, "web_search": False, "wake_words": ["ehi kosmora"]}})
    c = api.call("config.get", {})
    assert c["voice_pitch"] == 0.8 and c["web_search"] is False and c["api_key_set"] is True


def test_assistant_requires_link(api):
    with pytest.raises(ApiError):
        api.call("assistant.ask", {"text": "ciao"})


def test_hub_protocol(tmp_path):
    hub = Hub(tmp_path / "kosmora.sock").start()
    sub = socket.socket(socket.AF_UNIX)
    sub.connect(str(hub.path))
    sub.sendall(b"subscribe\n")
    for _ in range(50):
        if hub.has_shell:
            break
        time.sleep(0.01)
    assert hub.has_shell

    hub.handle_line('ask {"text": "che ore sono"}')
    assert hub.trigger.is_set() and hub.pop_ask() == "che ore sono"

    result = {}
    t = threading.Thread(target=lambda: result.setdefault("ok", hub.request_confirmation("Motivo", "rm x", 5)))
    t.start()
    f = sub.makefile("r")
    event = json.loads(f.readline())
    assert event["type"] == "confirm" and event["command"] == "rm x"
    sub.sendall(f'confirm {{"id": "{event["id"]}", "answer": true}}\n'.encode())
    t.join(3)
    assert result["ok"] is True
    sub.close()


def test_hub_call_roundtrip(tmp_path):
    hub = Hub(tmp_path / "n.sock").start()
    hub.on_call = lambda method, params: {"echo": method, "p": params}
    s = socket.socket(socket.AF_UNIX)
    s.connect(str(hub.path))
    s.sendall(b"subscribe\n")
    for _ in range(50):
        if hub.has_shell:
            break
        time.sleep(0.01)
    s.sendall(b'call {"id": "r1", "method": "agents.state", "params": {"x": 1}}\n')
    ev = json.loads(s.makefile("r").readline())
    assert ev == {"type": "result", "id": "r1", "result": {"echo": "agents.state", "p": {"x": 1}}}
    hub.on_call = lambda m, p: (_ for _ in ()).throw(ValueError("Agente sconosciuto"))
    s.sendall(b'call {"id": "r2", "method": "agents.run"}\n')
    ev = json.loads(s.makefile("r").readline())
    assert ev["error"] == "Agente sconosciuto"
    s.close()


def test_providers_profile_agents(api, monkeypatch):
    monkeypatch.setattr(Api, "_check_key", staticmethod(lambda key, provider="anthropic": None))
    provs = api.call("providers.list", {})
    assert provs[0]["id"] == "anthropic" and provs[0]["available"] and "Stati Uniti" in provs[0]["dataNote"]
    with pytest.raises(ApiError):
        api.call("setup.saveKey", {"key": "x", "provider": "deepseek"})   # non ancora disponibile
    qs = api.call("profile.questions", {})
    md = api.call("profile.build", {"answers": {qs[0]["id"]: "Giulia", "work": "Insegnante"}})
    assert "Giulia" in md and md.startswith("# Il mio profilo")
    api.call("profile.save", {"text": md})
    assert api.call("profile.get", {}) == md
    assert api.call("agents.state", {}) == {"agents": [], "pendingTotal": 0, "offline": True}
    with pytest.raises(ApiError):
        api.call("agents.run", {"agent": "posta"})


def test_shells_and_no_shell_confirm(api, tmp_path):
    shells = api.ui_root / "shells"
    for sid, contract in (("orbita", 1), ("terminale", 1), ("vecchia", None)):
        (shells / sid).mkdir(parents=True)
        (shells / sid / "index.html").write_text("<!doctype html>")
        (shells / sid / "manifest.json").write_text(json.dumps({"name": sid, "contract": contract}))
    assert [s["id"] for s in api.call("shells.list", {})] == ["orbita", "terminale"]   # senza contratto: esclusa
    assert api.call("shells.current", {}) == "orbita"
    api.call("shells.select", {"id": "terminale"})
    assert api.call("shells.current", {}) == "terminale"
    with pytest.raises(ApiError):
        api.call("shells.select", {"id": "vecchia"})
    with pytest.raises(ApiError):
        api.call("assistant.confirm", {"id": "x", "answer": True})   # la shell non può confermare
