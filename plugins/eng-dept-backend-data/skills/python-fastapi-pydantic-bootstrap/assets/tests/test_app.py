import asyncio
from collections.abc import Mapping
from typing import Annotated, Any

import pytest
from fastapi import Body, FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel, ConfigDict, ValidationError

from app.health import Check
from app.main import create_app
from app.settings import Settings
from app.token_verifier import InvalidTokenError, Principal, VerifierUnavailableError

GOOD = {"authorization": "Bearer good"}


class FakeVerifier:
    def verify(self, token: str) -> Principal:
        if token == "down":
            raise VerifierUnavailableError
        if token != "good":
            raise InvalidTokenError
        return Principal("u1", None, (), ())


class Echo(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str
    count: int


def settings(**over: Any) -> Settings:
    base: dict[str, Any] = {
        "app_env": "test", "auth_issuer": "i", "auth_audience": "a", "auth_jwks_url": "https://i/jwks",
        "otel_service_name": "api",
    }  # fmt: skip
    return Settings(_env_file=None, **(base | over))


def client(checks: Mapping[str, Check] | None = None, **over: Any) -> TestClient:
    app: FastAPI = create_app(settings(**over), FakeVerifier(), checks)

    @app.post("/t/echo")
    async def echo(body: Echo) -> Echo:
        return body

    @app.post("/t/raw")
    async def raw(body: Annotated[dict[str, Any], Body()]) -> int:
        return len(body)

    @app.get("/t/boom")
    async def boom() -> None:
        raise RuntimeError("postgresql://user:secret@host")

    return TestClient(app)


async def failing() -> None:
    raise RuntimeError("postgresql://user:secret@host")


async def hanging() -> None:
    await asyncio.sleep(60)


async def fine() -> None: ...


def test_live_ignores_dependencies_and_ready_hides_errors() -> None:
    http = client({"db": failing, "cache": hanging})
    assert http.get("/health/live").status_code == 200
    res = http.get("/health/ready")
    assert res.status_code == 503
    assert res.json() == {"status": "unavailable", "checks": {"db": "down", "cache": "down"}}


def test_ready_when_every_check_answers() -> None:
    assert client({"db": fine}).get("/health/ready").status_code == 200


@pytest.mark.parametrize(
    ("header", "status"),
    [("", 401), ("Bearer bad", 401), ("Basic eDp5", 401), ("Bearer down", 503), ("Bearer good", 200)],
)
def test_auth(header: str, status: int) -> None:
    res = client().get("/api/v1/me", headers={"authorization": header})
    assert res.status_code == status
    if status == 401:
        assert res.headers["www-authenticate"] == "Bearer"


def test_me_has_the_contract_shape() -> None:
    body = client().get("/api/v1/me", headers=GOOD).json()
    assert body == {"sub": "u1", "tenant_id": None, "roles": [], "scope": ""}


def test_client_supplied_identity_is_ignored() -> None:
    assert client().get("/api/v1/me", headers={"x-user-id": "admin"}).status_code == 401


@pytest.mark.parametrize(
    ("body", "status", "code"),
    [
        (b"{", 422, "VALIDATION_FAILED"),
        (b'{"name":"a","count":"1"}', 422, "VALIDATION_FAILED"),
        (b'{"name":"a","count":1,"password":"hunter2"}', 422, "VALIDATION_FAILED"),
        (b'{"name":"' + b"x" * 1_100_000 + b'","count":1}', 413, "BODY_TOO_LARGE"),
    ],
    ids=["malformed", "string-for-int", "unknown-field", "too-large"],
)
def test_error_shape(body: bytes, status: int, code: str) -> None:
    res = client().post("/t/echo", content=body, headers={"content-type": "application/json"})
    error = res.json()["error"]
    assert (res.status_code, error["code"]) == (status, code)
    assert error["requestId"] == res.headers["x-request-id"]
    assert "hunter2" not in res.text


def test_chunked_body_is_limited_too() -> None:
    def chunks() -> Any:
        yield b'{"a":"'
        for _ in range(20):
            yield b"x" * 100_000
        yield b'"}'

    res = client().post("/t/raw", content=chunks(), headers={"content-type": "application/json"})
    assert res.status_code == 413


def test_valid_body_passes() -> None:
    assert client().post("/t/echo", json={"name": "a", "count": 1}).status_code == 200


def test_unknown_errors_are_not_described() -> None:
    res = client().get("/t/boom")
    assert res.status_code == 500
    assert res.json()["error"]["code"] == "INTERNAL"
    assert "secret" not in res.text


def test_request_id_kept_or_replaced() -> None:
    http = client()
    kept = http.get("/nope", headers={"x-request-id": "abcdefgh-1"})
    assert kept.status_code == 404
    assert kept.json()["error"]["requestId"] == "abcdefgh-1" == kept.headers["x-request-id"]
    assert len(http.get("/nope", headers={"x-request-id": "bad id"}).headers["x-request-id"]) == 36


def test_docs_are_off_unless_enabled() -> None:
    assert client().get("/openapi.json").status_code == 404
    assert client(openapi_enabled=True).get("/openapi.json").status_code == 200


def test_cors_answers_listed_origins_only_even_on_errors() -> None:
    http = client(cors_allowed_origins="https://app.test, https://b.test")
    allowed = http.get("/t/boom", headers={"origin": "https://app.test"})
    assert allowed.headers["access-control-allow-origin"] == "https://app.test"
    denied = http.get("/t/boom", headers={"origin": "https://evil.test"})
    assert "access-control-allow-origin" not in denied.headers


def test_startup_fails_without_printing_values(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PORT", "secret-value")
    with pytest.raises(ValidationError) as caught:
        settings()
    assert "port" in str(caught.value)
    assert "secret-value" not in str(caught.value)
    with pytest.raises(ValidationError):
        settings(port=1, cors_allowed_origins="*")
