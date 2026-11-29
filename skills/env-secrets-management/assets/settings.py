"""Config boundary for Python (pydantic-settings). `python settings.py --print-keys` lists keys.

Settings() is called once at start-up. Values from files: set <NAME>_FILE.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Annotated, Literal

from pydantic import AfterValidator, AnyHttpUrl, Field, TypeAdapter, SecretStr, ValidationError, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


def _http_url(v: str) -> str:
    # Keep the original text: AnyHttpUrl appends "/" and would break issuer comparison.
    TypeAdapter(AnyHttpUrl).validate_python(v)
    return v


HttpUrlStr = Annotated[str, AfterValidator(_http_url)]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(frozen=True, extra="ignore", hide_input_in_errors=True, env_ignore_empty=True)

    APP_ENV: Literal["local", "test", "staging", "production"]
    PORT: int = Field(ge=1, le=65535)
    DATABASE_URL: SecretStr
    CORS_ALLOWED_ORIGINS: Annotated[list[str], NoDecode]
    AUTH_ISSUER: HttpUrlStr
    AUTH_AUDIENCE: str = Field(min_length=1)
    AUTH_JWKS_URL: HttpUrlStr

    @field_validator("CORS_ALLOWED_ORIGINS", mode="before")
    @classmethod
    def _split(cls, v: object) -> object:
        return [o.strip() for o in v.split(",") if o.strip()] if isinstance(v, str) else v


class ConfigError(RuntimeError):
    pass


def load_settings() -> Settings:
    values: dict[str, str] = {}
    for key in Settings.model_fields:
        path = os.environ.get(f"{key}_FILE")
        if not path:
            continue
        if os.environ.get(key):
            raise ConfigError(f"{key}: set either {key} or {key}_FILE, not both")
        try:
            values[key] = Path(path).read_text(encoding="utf-8").rstrip("\r\n")
        except OSError as exc:
            raise ConfigError(f"{key}_FILE: cannot read file") from exc
    try:
        return Settings(**values)
    except ValidationError as exc:
        lines = [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors(include_input=False, include_url=False)]
        raise ConfigError("Invalid configuration:\n  " + "\n  ".join(lines)) from None


if __name__ == "__main__":
    if "--print-keys" in sys.argv:
        print("\n".join(Settings.model_fields))
    else:
        try:
            print(load_settings())  # SecretStr masks itself
        except ConfigError as exc:
            sys.exit(str(exc))
