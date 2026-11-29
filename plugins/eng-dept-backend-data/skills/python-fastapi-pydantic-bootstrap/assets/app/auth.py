from typing import Annotated

from fastapi import Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.errors import AppError
from app.token_verifier import (
    InvalidTokenError,
    Principal,
    TokenVerifier,
    VerifierUnavailableError,
)

_bearer = HTTPBearer(auto_error=False)
_CHALLENGE = {"www-authenticate": "Bearer"}


async def current_principal(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> Principal:
    if credentials is None:
        raise AppError(401, "UNAUTHENTICATED", "Missing access token", None, _CHALLENGE)
    verifier: TokenVerifier = request.app.state.verifier
    try:
        # The verifier may fetch keys with blocking I/O.
        return await run_in_threadpool(verifier.verify, credentials.credentials)
    except InvalidTokenError:
        raise AppError(401, "UNAUTHENTICATED", "Invalid access token", None, _CHALLENGE) from None
    except VerifierUnavailableError:
        raise AppError(503, "AUTH_UNAVAILABLE", "Cannot verify tokens now") from None


CurrentPrincipal = Annotated[Principal, Depends(current_principal)]
