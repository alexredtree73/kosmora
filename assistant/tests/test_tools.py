from types import SimpleNamespace as NS

from kosmora_assistant.config import Config, save_api_key
from kosmora_assistant.models import piper_urls
from kosmora_assistant.stt import clean_transcript
from kosmora_assistant.tools import ToolExecutor, find_application, is_safe_command
from kosmora_assistant.tts import clean_for_speech
from kosmora_assistant.wakeword import matches_wake


class FakeConfirmer:
    def __init__(self, answer):
        self.answer = answer
        self.asked = []

    def ask(self, title, text, command=None):
        self.asked.append(text)
        return self.answer


def fake_runner(calls):
    def run(argv, **kwargs):
        calls.append(argv)
        return NS(returncode=0, stdout="ok", stderr="")
    return run


def test_safe_commands():
    assert is_safe_command("df -h")
    assert is_safe_command("ls -la")
    assert not is_safe_command("rm -rf ~")
    assert not is_safe_command("ls; rm -rf ~")
    assert not is_safe_command("echo $(cat ~/.config/kosmora/secrets.env)")
    assert not is_safe_command("ls > /etc/passwd")
    assert not is_safe_command("")


def test_dangerous_command_needs_confirmation():
    calls = []
    confirmer = FakeConfirmer(answer=False)
    ex = ToolExecutor(confirmer, runner=fake_runner(calls))
    result = ex.run("run_command", {"command": "rm -rf ~/Scaricati/vecchio", "reason": "pulizia"})
    assert result.error and calls == [] and confirmer.asked

    confirmer.answer = True
    result = ex.run("run_command", {"command": "rm -rf ~/Scaricati/vecchio", "reason": "pulizia"})
    assert not result.error and calls == [["bash", "-c", "rm -rf ~/Scaricati/vecchio"]]


def test_safe_command_runs_without_confirmation():
    calls = []
    confirmer = FakeConfirmer(answer=False)
    ex = ToolExecutor(confirmer, runner=fake_runner(calls))
    assert not ex.run("run_command", {"command": "df -h", "reason": "spazio"}).error
    assert calls == [["df", "-h"]] and confirmer.asked == []


def test_unknown_tool_and_bad_url():
    ex = ToolExecutor(FakeConfirmer(True), runner=fake_runner([]))
    assert ex.run("format_disk", {}).error
    assert ex.run("open_url", {"url": "file:///etc/shadow"}).error


def test_find_application(tmp_path):
    (tmp_path / "firefox-esr.desktop").write_text(
        "[Desktop Entry]\nType=Application\nName=Firefox ESR\nName[it]=Firefox ESR\nGenericName=Web Browser\n"
        "GenericName[it]=Browser web\nKeywords=internet;web;\n"
    )
    (tmp_path / "hidden.desktop").write_text("[Desktop Entry]\nName=Firefox Helper\nNoDisplay=true\n")
    assert find_application("firefox", [tmp_path]) == "firefox-esr"
    assert find_application("browser web", [tmp_path]) == "firefox-esr"
    assert find_application("internet", [tmp_path]) == "firefox-esr"
    assert find_application("photoshop", [tmp_path]) is None


def test_config_roundtrip_and_secret_permissions(tmp_path):
    cfg = Config(whisper_model="small", wake_words=["ehi kosmora", 'ok "kosmora"'])
    cfg.save(tmp_path / "config.toml")
    loaded = Config.load(tmp_path / "config.toml")
    assert loaded == cfg

    secret = tmp_path / "secrets.env"
    save_api_key("sk-ant-test\n", secret)
    assert secret.read_text() == "ANTHROPIC_API_KEY=sk-ant-test\n"
    assert (secret.stat().st_mode & 0o777) == 0o600


def test_text_helpers():
    assert clean_for_speech("**Ciao** vedi https://esempio.it\n- uno") == \
        "Ciao vedi il link che ti ho mostrato uno"
    assert clean_transcript(" Sottotitoli a cura di QTSS ") == ""
    assert clean_transcript(" apri firefox ") == "apri firefox"
    assert matches_wake("ehi   kosmora", ["ehi kosmora"])
    assert matches_wake("ehi cosmo ora", ["ehi kosmora"])      # come lo sente il modello italiano
    assert not matches_wake("ehi cosmo", ["ehi kosmora"])
    assert not matches_wake("[unk]", ["ehi kosmora"])


def test_piper_urls():
    onnx, js = piper_urls("it_IT-paola-medium")
    assert onnx.endswith("/it/it_IT/paola/medium/it_IT-paola-medium.onnx")
    assert js.endswith(".onnx.json")


def test_profile_build_and_proposals(tmp_path, monkeypatch):
    from kosmora_assistant import config as cfg
    from kosmora_assistant.profile import QUESTIONS, build_profile, save_profile

    monkeypatch.setattr(cfg, "PROFILE_FILE", tmp_path / "utente.md")
    md = build_profile({"name": "Marco", "work": "Architetto", "tone": "  breve  ", "private": ""})
    assert md.startswith("# Il mio profilo") and "## Come chiamarmi\n\nMarco" in md and "## Lavoro\n\nArchitetto" in md and "## Come parlarmi\n\nbreve" in md
    assert "Da non sapere" not in md
    assert len({q["id"] for q in QUESTIONS}) == len(QUESTIONS)
    save_profile(md)
    assert (tmp_path / "utente.md").stat().st_mode & 0o777 == 0o600

    confirmer = FakeConfirmer(answer=False)
    ex = ToolExecutor(confirmer, runner=fake_runner([]))
    ex.run("propose_profile_update", {"fact": "Lavoro fino alle 20"})
    assert "Da ricordare" not in (tmp_path / "utente.md").read_text()
    confirmer.answer = True
    assert not ex.run("propose_profile_update", {"fact": "Lavoro fino alle 20", "reason": "orari"}).error
    text = (tmp_path / "utente.md").read_text()
    assert "## Da ricordare" in text and "- Lavoro fino alle 20" in text
