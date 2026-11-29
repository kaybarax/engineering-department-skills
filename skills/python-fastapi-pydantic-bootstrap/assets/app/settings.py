from typing import Annotated, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    # hide_input_in_errors: a startup error names the variable, never its value.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    app_env: Literal["local", "test", "staging", "production"]
    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=0, le=65535)
    # NoDecode: the contract format is comma-separated, pydantic-settings would expect JSON.
    cors_allowed_origins: Annotated[list[str], NoDecode] = []
    auth_issuer: str = Field(min_length=1)
    auth_audience: str = Field(min_length=1)
    auth_jwks_url: str = Field(min_length=1)
    openapi_enabled: bool = False
    log_level: Literal["debug", "info", "warn", "error"] = "info"
    otel_service_name: str = Field(min_length=1)
    max_body_bytes: int = Field(default=1_048_576, ge=0)

    @field_validator("cors_allowed_origins", mode="before")
    @classmethod
    def split(cls, value: object) -> object:
        if isinstance(value, str):
            value = [item.strip() for item in value.split(",") if item.strip()]
        if isinstance(value, list) and "*" in value:
            raise ValueError("list origins, not *")
        return value
