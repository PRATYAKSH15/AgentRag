import time
from fastapi import Request, HTTPException, status, Depends
from app.core.redis import get_redis
from app.core.config import settings
import structlog

logger = structlog.get_logger()


async def rate_limiter(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    user_id = getattr(request.state, "user_id", None)
    key_identifier = f"user:{user_id}" if user_id else f"ip:{client_ip}"
    redis_key = f"rate_limit:{key_identifier}"

    try:
        redis = await get_redis()
        now = int(time.time())
        window_start = now - settings.RATE_LIMIT_WINDOW_SECONDS

        pipe = redis.pipeline()
        pipe.zremrangebyscore(redis_key, "-inf", window_start)
        pipe.zadd(redis_key, {str(now): now})
        pipe.zcard(redis_key)
        pipe.expire(redis_key, settings.RATE_LIMIT_WINDOW_SECONDS)
        results = await pipe.execute()

        request_count = results[2]
        if request_count > settings.RATE_LIMIT_REQUESTS:
            logger.warning("rate_limit.exceeded", identifier=key_identifier, count=request_count)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Try again later.",
                headers={"Retry-After": str(settings.RATE_LIMIT_WINDOW_SECONDS)},
            )
    except HTTPException:
        raise
    except Exception as e:
        # Don't block requests if Redis is down
        logger.error("rate_limit.redis_error", error=str(e))
