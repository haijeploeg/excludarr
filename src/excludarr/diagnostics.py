"""Credential-safe diagnostics shared by core execution and background jobs."""

from pydantic import BaseModel, SecretStr


def safe_error(config, error):
    message = f"{type(error).__name__}: {error}" if isinstance(error, BaseException) else str(error)

    secrets = set()

    def collect(value):
        if isinstance(value, BaseModel):
            for name in type(value).model_fields:
                item = getattr(value, name)
                if (
                    name in {"api_key", "token", "tmdb_token", "client_id", "url", "apprise_url"}
                    and item
                ):
                    secrets.add(
                        item.get_secret_value() if isinstance(item, SecretStr) else str(item)
                    )
                else:
                    collect(item)
        elif isinstance(value, dict):
            for item in value.values():
                collect(item)
        elif isinstance(value, (list, tuple)):
            for item in value:
                collect(item)

    collect(config)
    # Longest first: a short secret inside a longer one must not break the longer match.
    for secret in sorted(secrets, key=len, reverse=True):
        message = message.replace(secret, "[redacted]")
    return message
