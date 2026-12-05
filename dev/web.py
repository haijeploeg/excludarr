"""Use an isolated, writable UI config with the seeded development integrations."""

import os
import sys
from pathlib import Path

from ruamel.yaml import YAML

from dev.cli import CONFIG, REAL_CLI, environment
from dev.stack import SetupError
from excludarr.config import load_config


def seed_config(source: Path, destination: Path):
    if destination.exists():
        return
    parser = YAML()
    parser.preserve_quotes = True
    document = parser.load(source.read_text())
    document["database"] = "sqlite:////config/web/excludarr.db"
    for rule in document.get("rules", []):
        rule["preview"] = True
    destination.parent.mkdir(parents=True, exist_ok=True)
    with open(destination, "x", opener=lambda path, flags: os.open(path, flags, 0o600)) as handle:
        parser.dump(document, handle)


def main():
    try:
        env = environment()
        path = Path("/config/web/excludarr.yml")
        seed_config(CONFIG, path)
        args = sys.argv[1:] or ["web", "--host", "0.0.0.0", "--port", "8989"]
        if any(a == "--config" or a.startswith("--config=") for a in args):
            raise SetupError("The web development launcher uses its isolated /config/web config")
        os.environ.update(env)
        config, _ = load_config(path)
        from dev.stack import SERVICES

        if any(i and i.url != SERVICES[name] for name, i in vars(config.integrations).items()):
            raise SetupError("UI development connections must use the disposable stack")
        if config.database != "sqlite:////config/web/excludarr.db":
            raise SetupError("UI development requires its isolated database")
        os.execvpe(REAL_CLI, [REAL_CLI, "--config", str(path), *args], env)
    except (SetupError, OSError, ValueError):
        print(
            "Cannot start UI development; finish make dev-seed and check the isolated web config",
            file=sys.stderr,
        )
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
