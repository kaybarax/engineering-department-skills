"""Integration fixture: copy into tests/conftest.py. One throwaway database, one rollback per test."""

import os
import re
from collections.abc import AsyncIterator, Iterator, Mapping
from urllib.parse import unquote

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from testcontainers.community.postgres import PostgresContainer

LOOPBACK = {"localhost", "127.0.0.1", "[::1]"}
# Parameters that send some driver somewhere other than the host and database in the URL.
REDIRECTING_PARAMS = re.compile(r"host|hostaddr|port|service|servicefile|dbname|database|socket|unix_socket")
# libpq reads these even when the URL names a host.
REDIRECTING_ENV = ("PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE")


def _allowed_hosts(env: Mapping[str, str]) -> set[str]:
    hosts = set(LOOPBACK)
    for raw in env.get("DESTRUCTIVE_ALLOWED_HOSTS", "").split(","):
        name = raw.strip().lower()
        if not name:
            continue
        if not re.fullmatch(r"[a-z][a-z0-9_-]*", name) and name != "host.docker.internal":
            raise ValueError(f"DESTRUCTIVE_ALLOWED_HOSTS entry {name!r} is not a single-label name")
        hosts.add(name)
    return hosts


def assert_disposable(url: str, env: Mapping[str, str]) -> None:
    """Default deny, same rules as destructive-guard.mjs in database-migration-safety.

    Reasons never hold the URL, which has a password in it.
    It reads text only: it cannot see that localhost is a tunnel or port-forward to production.
    """
    if env.get("APP_ENV") not in {"local", "test"}:
        raise ValueError("APP_ENV must be local or test")
    for name in REDIRECTING_ENV:
        if env.get(name):
            raise ValueError(f"{name} is set and can redirect the connection")
    if re.search(r"[\s\\\x00-\x1f#]", url):
        raise ValueError("URL contains whitespace, a backslash, # or a control character")
    match = re.fullmatch(r"postgres(?:ql)?(?:\+[a-z0-9]+)?://([^/?]*)([^?]*)(?:\?(.*))?", url, re.IGNORECASE)
    if not match:
        raise ValueError("URL is not in postgresql://host form")
    authority, path, query = match.group(1), match.group(2), match.group(3) or ""
    if "@" in path or authority.count("@") > 1:
        raise ValueError('unescaped "@"; percent-encode it')
    for pair in query.split("&"):
        key = unquote(pair.split("=")[0]).strip().lower()
        if REDIRECTING_PARAMS.fullmatch(key):
            raise ValueError(f"query parameter {key!r} can redirect the connection")
    allowed = _allowed_hosts(env)
    for entry in authority.split("@")[-1].split(","):
        host = re.fullmatch(r"(\[[0-9a-f:]+\]|[a-z0-9._-]+)(?::[0-9]{1,5})?", entry, re.IGNORECASE)
        if not host:
            raise ValueError("empty or unparseable host")
        if host.group(1).lower() not in allowed:
            raise ValueError(f"host {host.group(1)!r} is not on the allowlist")


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    url = os.environ.get("TEST_DATABASE_URL")
    if url:
        try:
            assert_disposable(url, os.environ)
        except ValueError as error:
            pytest.exit(f"TEST_DATABASE_URL refused: {error}", returncode=2)
        yield url
        return
    image = os.environ.get("TEST_POSTGRES_IMAGE", "postgres:18-alpine")
    with PostgresContainer(image, driver="asyncpg") as pg:
        yield pg.get_connection_url()


@pytest_asyncio.fixture
async def session(database_url: str) -> AsyncIterator[AsyncSession]:
    engine = create_async_engine(database_url)
    async with engine.connect() as connection:
        transaction = await connection.begin()
        # "create_savepoint": a commit inside the code under test stays inside the outer transaction.
        async with AsyncSession(bind=connection, join_transaction_mode="create_savepoint") as s:
            yield s
        await transaction.rollback()
    await engine.dispose()
