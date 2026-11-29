from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager

import uvicorn
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import health
from app.auth import CurrentPrincipal
from app.errors import install_error_handlers
from app.health import Check
from app.logs import configure_logging
from app.middleware import RequestContext
from app.settings import Settings
from app.token_verifier import JwksTokenVerifier, TokenVerifier, to_me

api = APIRouter(prefix="/api/v1")


@api.get("/me")
async def me(principal: CurrentPrincipal) -> dict[str, object]:
    return to_me(principal)


def create_app(
    settings: Settings | None = None,
    verifier: TokenVerifier | None = None,
    checks: Mapping[str, Check] | None = None,
) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # Open pools here and add one check per required dependency to app.state.checks.
        yield
        # Close them here.

    app = FastAPI(
        lifespan=lifespan,
        openapi_url="/openapi.json" if settings.openapi_enabled else None,
    )
    app.state.verifier = verifier or JwksTokenVerifier(
        issuer=settings.auth_issuer,
        audience=settings.auth_audience,
        jwks_url=settings.auth_jwks_url,
    )
    app.state.checks = dict(checks or {})
    install_error_handlers(app)
    app.add_middleware(RequestContext, max_body_bytes=settings.max_body_bytes)
    app.add_middleware(  # added last, so it is outermost and error responses carry CORS headers
        CORSMiddleware,
        allow_origins=settings.cors_allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["authorization", "content-type", "x-request-id"],
        expose_headers=["x-request-id"],
    )
    app.include_router(health.router)
    app.include_router(api)
    return app


def run() -> None:
    settings = Settings()
    configure_logging(settings.otel_service_name, settings.log_level)
    # proxy_headers is off: turn it on with forwarded_allow_ips set to the proxy's address, never "*".
    uvicorn.run(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        proxy_headers=False,
        timeout_graceful_shutdown=15,
        server_header=False,
        log_config=None,  # the server's own lines go through configure_logging
        access_log=False,  # RequestContext writes the request line, without the query
    )


if __name__ == "__main__":
    run()
