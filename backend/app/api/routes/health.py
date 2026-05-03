from fastapi import APIRouter
from app.core.database import check_db_health
from app.core.redis import check_redis_health
from app.core.config import settings
from app.schemas.schemas import HealthResponse, DetailedHealthResponse

router = APIRouter(prefix="/health", tags=["health"])


@router.get("", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        environment=settings.APP_ENV,
    )


@router.get("/db", response_model=DetailedHealthResponse)
async def health_db() -> DetailedHealthResponse:
    db_ok = await check_db_health()
    redis_ok = await check_redis_health()
    overall = "ok" if db_ok and redis_ok else "degraded"
    return DetailedHealthResponse(
        status=overall,
        database=db_ok,
        redis=redis_ok,
    )
