"""Configuration errors, apart from config.py so its submodules can raise them too."""


class ConfigError(ValueError):
    # ValueError subclass so raising it inside a validator surfaces as a ValidationError.
    pass


class PublicConfigError(ConfigError):
    """A message built only from rule and source names, never values: safe to show in the UI."""
