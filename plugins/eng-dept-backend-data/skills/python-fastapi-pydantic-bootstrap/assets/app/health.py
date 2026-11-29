import asyncio
from collections.abc import Awaitable, Callable

from fastapi import APIRouter, Request, Response

Check = Callable[[], Awaitable[object]]
router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
async def live() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/ready")
async def ready(request: Request, response: Response) -> dict[str, object]:
    checks: dict[str, Check] = request.app.state.checks

    async def state(check: Check) -> str:
        try:
            async with asyncio.timeout(2):
                await check()
        except Exception:  # noqa: BLE001  # no error text: it may hold hostnames or credentials
            return "down"
        return "up"

    states = await asyncio.gather(*(state(check) for check in checks.values()))
    ok = all(s == "up" for s in states)
    response.status_code = 200 if ok else 503
    return {"status": "ok" if ok else "unavailable", "checks": dict(zip(checks, states, strict=True))}
