import json
import logging
import re
import sys
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.logs import ContractFormatter, configure_logging, request_id_var
from app.main import create_app
from app.settings import Settings
from app.token_verifier import Principal


class BrokenVerifier:
    def verify(self, token: str) -> Principal:
        raise RuntimeError("boom")


@pytest.fixture
def root() -> Iterator[logging.Logger]:
    logger = logging.getLogger()
    before = (logger.handlers, logger.level)
    yield logger
    logger.handlers, logger.level = before
    logging.captureWarnings(False)


def lines(capsys: pytest.CaptureFixture[str]) -> list[dict[str, Any]]:
    found = [json.loads(text) for text in capsys.readouterr().out.splitlines()]
    for line in found:
        assert line["service"] == "api"
        assert isinstance(line["msg"], str)
        assert line["level"] in ("debug", "info", "warn", "error")
        assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", line["time"])
    return found


def test_levels_fields_and_newlines(root: logging.Logger, capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("api", "info")
    log = logging.getLogger("x")
    log.debug("no")
    log.warning('a\n{"level":"error"} %s', 1)
    log.critical(
        "b", extra={"fields": {"level": "evil", "service": "evil", "orderId": 7, "nan": float("nan")}}
    )
    log.info("c", extra={"fields": {"when": sys, 1: {2}}})
    assert [line["level"] for line in lines(capsys)] == ["warn", "error", "info"]


def test_request_lines_carry_the_request_id(root: logging.Logger, capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("api", "info")
    settings = Settings(
        _env_file=None, app_env="test", auth_issuer="i", auth_audience="a", auth_jwks_url="https://i/jwks",
        otel_service_name="api",
    )  # fmt: skip
    http = TestClient(create_app(settings, BrokenVerifier()))
    headers = {"x-request-id": "req-12345678", "authorization": "Bearer CANARY"}
    http.get("/health/live?token=CANARY", headers=headers)
    http.get("/api/v1/me", headers=headers)
    http.get("/reset/CANARY", headers=headers)
    out = [line for line in lines(capsys) if line["logger"].startswith("app.")]
    assert [(line["msg"], line["level"]) for line in out] == [
        ("request", "info"),
        ("unhandled error", "error"),
        ("request", "error"),
        ("request", "info"),
    ]
    assert {line["requestId"] for line in out} == {"req-12345678"}
    assert [line.get("status") for line in out] == [200, None, 500, 404]
    assert [line.get("route") for line in out] == ["/health/live", None, "/api/v1/me", "unmatched"]
    assert "boom" in out[1]["error"]
    assert "CANARY" not in json.dumps(out)
    assert request_id_var.get() is None


def test_a_field_that_cannot_be_written_does_not_cost_the_line() -> None:
    record = logging.LogRecord("x", logging.INFO, "f", 1, "m", None, None)
    loop: list[object] = []
    loop.append(loop)
    record.fields = {"loop": loop}
    assert json.loads(ContractFormatter("api").format(record))["msg"] == "m"
