from dev.web import seed_config
from excludarr.config import load_config


def test_dev_web_copy_is_isolated_preview_only_and_not_overwritten(tmp_path):
    source = tmp_path / "manual.yml"
    destination = tmp_path / "web" / "excludarr.yml"
    source.write_text(
        "integrations:\n  radarr: {url: http://radarr:7878, api_key: private-key}\ndatabase: sqlite:////config/manual.db\nrules:\n  - name: Active manual test\n    target: radarr\n    action: unmonitor\n    when: {has_file: true}\n    preview: false\n"
    )
    seed_config(source, destination)
    config, _ = load_config(destination)
    assert config.rules[0].preview
    assert config.database == "sqlite:////config/web/excludarr.db"
    assert not load_config(source)[0].rules[0].preview
    destination.write_text("existing: unchanged")
    seed_config(source, destination)
    assert destination.read_text() == "existing: unchanged"
