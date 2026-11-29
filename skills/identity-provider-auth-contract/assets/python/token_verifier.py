"""Access-token verifier. The app depends only on TokenVerifier; the identity provider stays outside."""

import os
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import urlsplit

import jwt

ALLOWED = ("EdDSA", "ES256", "RS256")
# An unknown kid triggers a refetch at most this often, so forged kids cannot flood the provider.
REFRESH_COOLDOWN = 30.0
Claims = Mapping[str, Any]


class InvalidTokenError(Exception):
    """The token is bad: answer 401."""


class VerifierUnavailableError(Exception):
    """The key set could not be fetched: answer 503, never let the request through."""


@dataclass(frozen=True)
class Principal:
    subject: str
    tenant_id: str | None
    roles: tuple[str, ...]
    scopes: tuple[str, ...]


def to_me(principal: Principal) -> dict[str, object]:
    """Body of every /me route: $defs.Me in auth-contract.schema.json."""
    return {
        "sub": principal.subject,
        "tenant_id": principal.tenant_id,
        "roles": list(principal.roles),
        "scope": " ".join(principal.scopes),
    }


class TokenVerifier(Protocol):
    def verify(self, token: str) -> Principal: ...


def _default_claims(claims: Claims) -> tuple[str | None, tuple[str, ...]]:
    tenant, roles = claims.get("tenant_id"), claims.get("roles")
    return (
        tenant if isinstance(tenant, str) else None,
        tuple(r for r in roles if isinstance(r, str)) if isinstance(roles, list) else (),
    )


class JwksTokenVerifier:
    """Blocking (it may fetch keys). In async code call it through a thread pool."""

    def __init__(
        self,
        *,
        issuer: str,
        audience: str,
        jwks_url: str,
        algorithms: Sequence[str] = ALLOWED,
        map_claims: Callable[[Claims], tuple[str | None, tuple[str, ...]]] = _default_claims,
    ) -> None:
        if not issuer or not audience:
            raise ValueError("AUTH_ISSUER and AUTH_AUDIENCE are required")
        if not algorithms or any(a not in ALLOWED for a in algorithms):
            raise ValueError(f"algorithms must be a non-empty subset of {ALLOWED}")
        url = urlsplit(jwks_url)
        if url.scheme != "https" and url.hostname not in ("localhost", "127.0.0.1", "::1"):
            raise ValueError("AUTH_JWKS_URL must use https")
        self._issuer, self._audience = issuer, audience
        self._algorithms, self._map_claims = list(algorithms), map_claims
        self._keys = jwt.PyJWKClient(jwks_url, cache_keys=False, lifespan=300, timeout=3)
        self._lock = threading.Lock()
        self._refreshed_at = float("-inf")

    def _key(self, kid: object) -> jwt.PyJWK:
        for key in self._keys.get_signing_keys():
            if key.key_id == kid:
                return key
        with self._lock:
            refresh = time.monotonic() - self._refreshed_at > REFRESH_COOLDOWN
            if refresh:
                self._refreshed_at = time.monotonic()
        for key in self._keys.get_signing_keys(refresh=refresh):
            if key.key_id == kid:
                return key
        raise InvalidTokenError("unknown kid")

    def verify(self, token: str) -> Principal:
        try:
            header = jwt.get_unverified_header(token)
            # Checked before any key lookup, so a forged header cannot pick the algorithm.
            if header.get("alg") not in self._algorithms:
                raise InvalidTokenError("algorithm not allowed")
            key = self._key(header.get("kid"))
            claims = jwt.decode(
                token,
                key,
                algorithms=self._algorithms,
                issuer=self._issuer,
                audience=self._audience,
                leeway=30,
                options={"require": ["sub", "exp", "iat"]},
            )
        except jwt.PyJWKClientConnectionError as error:
            raise VerifierUnavailableError("key set unavailable") from error
        except (jwt.PyJWTError, ValueError) as error:
            raise InvalidTokenError("invalid token") from error
        if not claims["sub"]:
            raise InvalidTokenError("empty subject")
        tenant_id, roles = self._map_claims(claims)
        scope = claims.get("scope")
        return Principal(
            claims["sub"], tenant_id, roles, tuple(scope.split()) if isinstance(scope, str) else ()
        )


def verifier_from_env(env: Mapping[str, str] = os.environ) -> JwksTokenVerifier:
    """Reads the contract variables; raises KeyError at startup when one is missing."""
    return JwksTokenVerifier(
        issuer=env["AUTH_ISSUER"], audience=env["AUTH_AUDIENCE"], jwks_url=env["AUTH_JWKS_URL"]
    )
