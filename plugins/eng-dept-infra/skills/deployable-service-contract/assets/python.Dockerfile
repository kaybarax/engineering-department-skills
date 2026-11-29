# syntax=docker/dockerfile:1
# Python ASGI service with uv. Expects: pyproject.toml, uv.lock, package under src/, uvicorn as a dependency.
# Change APP_MODULE to the project's ASGI path.
FROM ghcr.io/astral-sh/uv:0.13.10@sha256:a3ea1357342c1a4bf9a0c53a3deb1b55379aefa037338d8113d5771efa01774f AS uv

FROM python:3.14.10-slim-trixie@sha256:f57c4c23b985d95deea5bc5249e2f9c8a512b4cc9d5d3fd31900cbd2f5f0a604 AS base
WORKDIR /app

FROM base AS build
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY . .
RUN uv sync --locked --no-dev --no-editable

FROM base AS runtime
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 HOST=0.0.0.0 PORT=8000 APP_MODULE=app.main:app
COPY --from=build --chown=root:root /app/.venv ./.venv
USER 1000:1000
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["python", "-c", "import os,urllib.request as u; u.urlopen('http://127.0.0.1:'+os.environ['PORT']+'/health/ready', timeout=4)"]
# exec makes uvicorn PID 1 so SIGTERM reaches it.
CMD ["sh", "-c", "exec uvicorn \"$APP_MODULE\" --host \"$HOST\" --port \"$PORT\""]
