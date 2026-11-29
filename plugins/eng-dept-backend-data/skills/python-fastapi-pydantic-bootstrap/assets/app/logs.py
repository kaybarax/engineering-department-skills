"""The log line of engineering-contract, with the standard library only.

It redacts nothing: pass named fields with `extra={"fields": {...}}`, never headers or bodies.
"""

import json
import logging
import sys
from contextvars import ContextVar
from datetime import UTC, datetime

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)


def level_name(number: int) -> str:
    """Also maps CRITICAL and levels in between to one of the four names."""
    if number < logging.INFO:
        return "debug"
    if number < logging.WARNING:
        return "info"
    return "warn" if number < logging.ERROR else "error"


class ContractFormatter(logging.Formatter):
    def __init__(self, service: str) -> None:
        super().__init__()
        self.service = service

    def format(self, record: logging.LogRecord) -> str:
        fields = getattr(record, "fields", None)
        line: dict[str, object] = {"logger": record.name}
        if isinstance(fields, dict):
            line |= {str(key): value for key, value in fields.items()}
        request_id = request_id_var.get()
        if request_id:
            line["requestId"] = request_id
        if record.exc_info:
            line["error"] = self.formatException(record.exc_info)
        line |= {  # last, so that a field cannot forge them
            "time": datetime.fromtimestamp(record.created, UTC)
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z"),
            "level": level_name(record.levelno),
            "service": self.service,
            "msg": record.getMessage(),
        }
        # allow_nan: NaN is not JSON, and one bad field must not cost the line.
        try:
            return json.dumps(line, default=str, allow_nan=False)
        except (TypeError, ValueError):
            return json.dumps({key: str(value) for key, value in line.items()})


def configure_logging(service: str, level: str) -> None:
    """Call once at start-up. Then every logger, the server's included, writes this line to stdout."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(ContractFormatter(service))
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level.upper())
    logging.captureWarnings(True)
