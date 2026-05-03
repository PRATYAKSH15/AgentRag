import asyncio
import google.generativeai as genai
from app.core.config import settings
import structlog

logger = structlog.get_logger()

_configured = False


def _ensure_configured() -> None:
    global _configured
    if not _configured:
        genai.configure(api_key=settings.GOOGLE_API_KEY)
        _configured = True


def _embed_single(text: str, task_type: str) -> list[float]:
    _ensure_configured()
    result = genai.embed_content(
        model="models/gemini-embedding-001",
        content=text,
        task_type=task_type,
        output_dimensionality=768,
    )
    embedding = result["embedding"]
    logger.info("embedding.success", dim=len(embedding))
    return embedding


async def embed_documents(texts: list[str]) -> list[list[float]]:
    loop = asyncio.get_event_loop()
    embeddings = []
    for text in texts:
        for attempt in range(3):
            try:
                embedding = await loop.run_in_executor(
                    None, _embed_single, text, "RETRIEVAL_DOCUMENT"
                )
                embeddings.append(embedding)
                break
            except Exception as e:
                if attempt == 2:
                    logger.error("embedding.all_attempts_failed", error=str(e))
                    raise
                logger.warning("embedding.retry", attempt=attempt, error=str(e)[:200])
                await asyncio.sleep(2 ** attempt)
    return embeddings


async def embed_query(text: str) -> list[float]:
    loop = asyncio.get_event_loop()
    for attempt in range(3):
        try:
            return await loop.run_in_executor(
                None, _embed_single, text, "RETRIEVAL_QUERY"
            )
        except Exception as e:
            if attempt == 2:
                raise
            logger.warning("embedding.retry", attempt=attempt, error=str(e)[:200])
            await asyncio.sleep(2 ** attempt)
    raise RuntimeError("embed_query failed after 3 attempts")
