import os

import pytest

from excludarr.config import ConfigError, load_config
from excludarr.config_store import ConfigConflict, ConfigStore


def setup_document():
    return {"integrations": {"radarr": {"url": "http://radarr:7878", "api_key": "private-key"}}}


def test_first_setup_and_redaction(tmp_path):
    path = tmp_path / "excludarr.yml"
    store = ConfigStore(path)
    assert store.read().revision == "absent"
    doc = store.update(setup_document(), "absent")
    assert "private-key" not in str(doc)
    assert doc.secrets["integrations.radarr.api_key"] == {"configured": True, "source": "file"}
    assert load_config(path)[0].integrations.radarr.api_key == "private-key"
    assert os.stat(path).st_mode & 0o777 == 0o600
    assert store.load_runtime()[1] == doc.revision


def test_preserves_comments_env_secret_and_unedited_fields(tmp_path, monkeypatch):
    monkeypatch.setenv("ARR_KEY", "resolved-private-key")
    path = tmp_path / "excludarr.yml"
    path.write_text(
        '# My library\nintegrations:\n  radarr:\n    url: http://radarr:7878\n    api_key: "${ARR_KEY}" # keep secret outside YAML\nrules: []\n'
    )
    store = ConfigStore(path)
    doc = store.read()
    assert "ARR_KEY" not in str(doc)
    updated = store.update({"profile": {"locale": "nl_NL"}}, doc.revision)
    assert "${ARR_KEY}" in path.read_text()
    assert "# My library" in path.read_text()
    assert "# keep secret outside YAML" in path.read_text()
    assert "rules: []" in path.read_text()
    assert updated.secrets["integrations.radarr.api_key"]["source"] == "environment"
    assert "resolved-private-key" not in path.read_text()


def test_conflict_and_invalid_update_do_not_write(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    old = store.update(setup_document(), "absent")
    store.update({"profile": {"locale": "nl_NL"}}, old.revision)
    before = store.path.read_bytes()
    with pytest.raises(ConfigConflict):
        store.update({"profile": {"locale": "de_DE"}}, old.revision)
    with pytest.raises(ConfigError):
        store.update({"integrations": {"radarr": None}}, store.read().revision)
    assert store.path.read_bytes() == before


def test_replacement_removal_and_placeholder_rejection(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    doc = store.update(setup_document(), "absent")
    for placeholder in ("", "********", "${MISSING}"):
        with pytest.raises(ConfigError):
            store.update({"integrations": {"radarr": {"api_key": placeholder}}}, doc.revision)
    doc = store.update(
        {
            "integrations": {
                "radarr": {"api_key": "new-private-key"},
                "sonarr": {"url": "http://sonarr:8989", "api_key": "sonarr-private"},
            }
        },
        doc.revision,
    )
    doc = store.update({"integrations": {"radarr": None}}, doc.revision)
    assert "radarr" not in doc.data["integrations"]
    assert load_config(store.path)[0].integrations.sonarr is not None


def test_failed_replace_leaves_original_and_releases_lock(tmp_path, monkeypatch):
    store = ConfigStore(tmp_path / "excludarr.yml")
    doc = store.update(setup_document(), "absent")
    before = store.path.read_bytes()
    with monkeypatch.context() as patch:
        patch.setattr(
            "excludarr.config_store.os.replace",
            lambda *a: (_ for _ in ()).throw(OSError("private-key")),
        )
        with pytest.raises(ConfigError) as error:
            store.update({"profile": {"locale": "nl_NL"}}, doc.revision)
        assert "private-key" not in str(error.value)
    assert store.path.read_bytes() == before
    store.update({"profile": {"locale": "nl_NL"}}, doc.revision)
    assert not list(tmp_path.glob("*.tmp"))


def test_duplicate_keys_and_invalid_yaml_do_not_leak(tmp_path):
    path = tmp_path / "excludarr.yml"
    store = ConfigStore(path)
    for text in ("integrations: {}\nintegrations: {}", "private-key: ["):
        path.write_text(text)
        with pytest.raises(ConfigError) as error:
            store.read()
        assert "private-key" not in str(error.value)


def test_tmdb_credentials_are_write_only(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    patch = setup_document() | {
        "list_proxy": {
            "api_key": "feed-private",
            "tmdb_token": "tmdb-private",
            "sources": {},
            "lists": {},
        }
    }
    doc = store.update(patch, "absent")
    assert "tmdb-private" not in str(doc)


def test_source_client_id_is_write_only(tmp_path):
    from excludarr.config_store import _redact

    secrets = {}
    assert _redact({"client_id": "private-client-id"}, secrets) == {}
    assert secrets["client_id"]["configured"]


def test_editing_aliased_integration_does_not_change_other_integration(tmp_path):
    path = tmp_path / "excludarr.yml"
    path.write_text(
        "integrations:\n  radarr: &arr\n    url: http://original\n    api_key: private-key\n  sonarr: *arr\n"
    )
    store = ConfigStore(path)
    doc = store.update(
        {"integrations": {"radarr": {"url": "http://changed"}}}, store.read().revision
    )
    assert doc.data["integrations"]["radarr"]["url"] == "http://changed"
    assert doc.data["integrations"]["sonarr"]["url"] == "http://original"


def test_nested_rule_round_trip_retains_action_options_and_order(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    rule = {
        "name": "Nested",
        "target": "radarr",
        "action": "monitor",
        "search": True,
        "grace_period": "14d",
        "when": {
            "any": [
                {"all": [{"has_file": False}, {"not": {"streaming": "my_providers"}}]},
                {"year": {"min": 2000, "max": 2020}},
            ]
        },
        "unless": [{"tag": ["keep", "protected"]}],
    }
    first = store.update(
        setup_document() | {"profile": {"providers": ["Netflix"]}, "rules": [rule]}, "absent"
    )
    edited = first.data["rules"][0]
    edited["name"] = "Renamed"
    result = store.update({"rules": [edited]}, first.revision)
    assert result.data["rules"][0] == rule | {"name": "Renamed"}
    assert load_config(store.path)[0].rules[0].search


def test_save_keeps_mode_and_writes_in_place_on_bind_mounted_file(tmp_path, monkeypatch):
    import errno

    path = tmp_path / "excludarr.yml"
    store = ConfigStore(path)
    doc = store.update(setup_document(), "absent")
    os.chmod(path, 0o644)
    doc = store.update({"integrations": {"radarr": {"url": "http://radarr:1"}}}, doc.revision)
    assert os.stat(path).st_mode & 0o777 == 0o644

    def busy(*_):
        raise OSError(errno.EBUSY, "Device or resource busy")

    monkeypatch.setattr(os, "replace", busy)
    store.update({"integrations": {"radarr": {"url": "http://radarr:2"}}}, doc.revision)
    assert load_config(path)[0].integrations.radarr.url == "http://radarr:2"
    assert [p.name for p in tmp_path.iterdir() if p.suffix == ".tmp"] == []


def test_apprise_url_is_write_only_and_kept_per_channel(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    channels = {"a": {"apprise_url": "json://host-a/x"}, "b": {"apprise_url": "json://host-b/y"}}
    doc = store.update({**setup_document(), "notifications": channels}, "absent")
    assert "host-a" not in str(doc.data)
    assert doc.secrets["notifications.a.apprise_url"]["configured"]
    patch = {"notifications": {"a": {"name": "Renamed", "events": ["run_failed"]}, "b": None}}
    store.update(patch, doc.revision)
    cfg = load_config(tmp_path / "excludarr.yml")[0]
    assert cfg.notifications["a"].apprise_url == "json://host-a/x"
    assert cfg.notifications["a"].name == "Renamed"
    assert "b" not in cfg.notifications


def test_list_source_errors_name_the_rule_and_source(tmp_path):
    store = ConfigStore(tmp_path / "excludarr.yml")
    doc = store.update(
        {**setup_document(), "list_proxy": {"sources": {"mcu": {"type": "stevenlu"}}}}, "absent"
    )
    rule = {"name": "keep", "target": "radarr", "action": "delete", "when": {"in_list": "gone"}}
    with pytest.raises(ConfigError, match="rule 'keep': unknown list source: gone"):
        store.update({"rules": [rule]}, doc.revision)
