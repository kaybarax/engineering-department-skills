import base64
import hashlib
import hmac
import json
import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ed25519, rsa

from token_verifier import InvalidTokenError, JwksTokenVerifier, VerifierUnavailableError

ISSUER, AUDIENCE = "https://issuer.test", "api"
ED = ed25519.Ed25519PrivateKey.generate()
STRANGER = ed25519.Ed25519PrivateKey.generate()
RSA = rsa.generate_private_key(public_exponent=65537, key_size=2048)
KEYS = [
    jwt.algorithms.OKPAlgorithm.to_jwk(ED.public_key(), as_dict=True) | {"kid": "ed", "alg": "EdDSA"},
    jwt.algorithms.RSAAlgorithm.to_jwk(RSA.public_key(), as_dict=True) | {"kid": "rsa", "alg": "RS256"},
]


def serve(status: int, body: bytes) -> Iterator[str]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(status)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args: object) -> None: ...

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/jwks"
    server.shutdown()
    server.server_close()


@pytest.fixture(scope="module")
def jwks_url() -> Iterator[str]:
    yield from serve(200, json.dumps({"keys": KEYS}).encode())


@pytest.fixture
def broken_url() -> Iterator[str]:
    yield from serve(500, b"")


def verifier(url: str, **over: Any) -> JwksTokenVerifier:
    return JwksTokenVerifier(**({"issuer": ISSUER, "audience": AUDIENCE, "jwks_url": url} | over))


def token(key: Any = ED, alg: str = "EdDSA", kid: str = "ed", drop: str = "", **over: Any) -> str:
    now = int(time.time())
    claims = {
        "iss": ISSUER, "aud": AUDIENCE, "sub": "u1", "iat": now, "exp": now + 300,
        "tenant_id": "t1", "roles": ["admin"], "scope": "read write",
    } | over  # fmt: skip
    claims.pop(drop, None)
    return jwt.encode(claims, key, algorithm=alg, headers={"kid": kid})


def hs256_with_public_key() -> str:
    pem = RSA.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )

    def b64(data: bytes) -> bytes:
        return base64.urlsafe_b64encode(data).rstrip(b"=")

    body = jwt.decode(token(), options={"verify_signature": False})
    signed = b64(b'{"alg":"HS256","kid":"rsa"}') + b"." + b64(json.dumps(body).encode())
    return (signed + b"." + b64(hmac.new(pem, signed, hashlib.sha256).digest())).decode()


def test_accepts_valid(jwks_url: str) -> None:
    got = verifier(jwks_url).verify(token())
    assert (got.subject, got.tenant_id, got.roles, got.scopes) == ("u1", "t1", ("admin",), ("read", "write"))


@pytest.mark.parametrize(
    "bad",
    [
        token(iss="https://evil.test"),
        token(aud="other"),
        token(exp=int(time.time()) - 300),
        token(nbf=int(time.time()) + 600),
        token(sub=""),
        token(drop="exp"),
        token(drop="sub"),
        token(kid="nope"),
        token(key=STRANGER),
        token(key=None, alg="none"),
        hs256_with_public_key(),
        "a.b.c",
        "",
    ],
    ids="iss aud exp nbf empty-sub no-exp no-sub kid sig none hs256 junk empty".split(),
)
def test_rejects(jwks_url: str, bad: str) -> None:
    with pytest.raises(InvalidTokenError):
        verifier(jwks_url).verify(bad)


def test_fixed_algorithm_list(jwks_url: str) -> None:
    rs = token(RSA, "RS256", "rsa")
    assert verifier(jwks_url).verify(rs).subject == "u1"
    with pytest.raises(InvalidTokenError):
        verifier(jwks_url, algorithms=["EdDSA"]).verify(rs)


def test_forged_kids_do_not_flood_the_provider(jwks_url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    subject = verifier(jwks_url)
    subject.verify(token())
    fetches = 0
    original = subject._keys.fetch_data

    def counted() -> Any:
        nonlocal fetches
        fetches += 1
        return original()

    monkeypatch.setattr(subject._keys, "fetch_data", counted)
    for n in range(20):
        with pytest.raises(InvalidTokenError):
            subject.verify(token(kid=f"forged-{n}"))
    assert fetches == 1


def test_unreachable_is_unavailable(broken_url: str) -> None:
    for url in ("http://127.0.0.1:1/jwks", broken_url):
        with pytest.raises(VerifierUnavailableError):
            verifier(url).verify(token())


@pytest.mark.parametrize(
    "over",
    [{"algorithms": ["HS256"]}, {"algorithms": []}, {"jwks_url": "http://idp.test/j"}, {"audience": ""}],
)
def test_configuration_fails_closed(over: dict[str, Any]) -> None:
    with pytest.raises(ValueError, match=r"required|subset|https"):
        verifier("https://idp.example/jwks", **over)
