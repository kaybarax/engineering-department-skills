"""Tests the guard in assets/conftest_postgres.py without its dependencies. Run: python3 test_conftest_guard.py"""

import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock

for name in (
    "pytest", "pytest_asyncio", "sqlalchemy", "sqlalchemy.ext", "sqlalchemy.ext.asyncio",
    "testcontainers", "testcontainers.community", "testcontainers.community.postgres",
):
    sys.modules[name] = MagicMock()
path = Path(__file__).resolve().parent.parent / "assets" / "conftest_postgres.py"
spec = importlib.util.spec_from_file_location("conftest_postgres", path)
conftest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(conftest)
guard = conftest.assert_disposable

OK = "postgresql+asyncpg://u:p@localhost:5432/app"
REFUSED = [
    "", "localhost/app", "postgresql:///app", "mysql://localhost/app",
    "postgresql://u:p@postgres/app", "postgresql://u:p@db.example.com/app", "postgresql://u:p@127.0.0.1.nip.io/app",
    "postgresql://localhost@db.example.com/app", "postgresql://u:p@localhost@db.example.com/app",
    "postgresql://localhost/app@db.example.com", "postgresql://localhost\\@db.example.com/app",
    "postgresql://localhost#@db.example.com/app", "postgresql://%6cocalhost/app",
    "postgresql+asyncpg://u:p@localhost/app?host=db.example.com",
    "postgresql://localhost/app?sslmode=disable&%68ost=db.example.com", "postgresql://localhost/app?HOSTADDR=10.0.0.5",
    "postgresql://localhost/app?service=prod", "postgresql://localhost/app?database=prod",
    "postgresql://localhost,db.example.com/app", "postgresql://localhost,/app",
]


class Guard(unittest.TestCase):
    def test_refuses_urls(self):
        for url in REFUSED:
            with self.subTest(url), self.assertRaises(ValueError) as caught:
                guard(url.replace(":p@", ":hunter2@"), {"APP_ENV": "test"})
            self.assertNotIn("hunter2", str(caught.exception))

    def test_refuses_environment(self):
        for env in ({}, {"APP_ENV": "production"}, {"APP_ENV": "TEST"}, {"APP_ENV": "test", "PGSERVICE": "x"},
                    {"APP_ENV": "test", "DESTRUCTIVE_ALLOWED_HOSTS": "db.example.com"}):
            with self.subTest(env), self.assertRaises(ValueError):
                guard(OK, env)

    def test_allows(self):
        guard(OK, {"APP_ENV": "local"})
        guard("postgresql://u@[::1]:5432/app?sslmode=disable", {"APP_ENV": "test"})
        guard("postgresql://u:p@postgres/app", {"APP_ENV": "test", "DESTRUCTIVE_ALLOWED_HOSTS": "redis, postgres"})


if __name__ == "__main__":
    unittest.main()
