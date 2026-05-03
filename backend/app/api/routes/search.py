from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.middleware.auth import get_current_user
from app.middleware.rate_limit import rate_limiter
from app.models.models import User
from app.schemas.schemas import SearchRequest, SearchResponse
from app.services.retrieval_service import hybrid_search
import structlog

logger = structlog.get_logger()
router = APIRouter(prefix="/search", tags=["search"])


@router.post("", response_model=SearchResponse, dependencies=[Depends(rate_limiter)])
async def search(
    payload: SearchRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SearchResponse:
    results = await hybrid_search(
        query=payload.query,
        owner_id=current_user.id,
        db=db,
        document_ids=payload.document_ids,
        top_k=payload.top_k,
    )
    return SearchResponse(
        results=results,
        total=len(results),
        query=payload.query,
    )
