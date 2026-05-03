import uuid
from typing import Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.services.embedding_service import embed_query
from app.schemas.schemas import SearchResult
import structlog

logger = structlog.get_logger()

RRF_K = 60
SEMANTIC_WEIGHT = 0.7
KEYWORD_WEIGHT = 0.3


async def hybrid_search(
    query: str,
    owner_id: uuid.UUID,
    db: AsyncSession,
    document_ids: Optional[list[uuid.UUID]] = None,
    top_k: int = 10,
) -> list[SearchResult]:
    query_embedding = await embed_query(query)
    embedding_str = "[" + ",".join(str(v) for v in query_embedding) + "]"

    doc_filter = ""
    params: dict = {
        "owner_id": str(owner_id),
        "query_text": query,
        "top_k": top_k * 3,
    }

    if document_ids:
        doc_ids_str = ",".join(f"'{str(d)}'" for d in document_ids)
        doc_filter = f"AND dc.document_id IN ({doc_ids_str})"

    # Semantic search via pgvector
    semantic_sql = text(f"""
        SELECT
            dc.id::text AS chunk_id,
            dc.document_id::text,
            d.original_filename AS document_name,
            dc.content,
            dc.page_number,
            1 - (dc.embedding <=> '{embedding_str}'::vector) AS score,
            ROW_NUMBER() OVER (ORDER BY dc.embedding <=> '{embedding_str}'::vector) AS rank
        FROM document_chunks dc
        JOIN documents d ON dc.document_id = d.id
        WHERE dc.owner_id = :owner_id
          AND dc.embedding IS NOT NULL
          {doc_filter}
        ORDER BY dc.embedding <=> '{embedding_str}'::vector
        LIMIT :top_k
    """)

    # Full-text search via PostgreSQL BM25
    keyword_sql = text(f"""
        SELECT
            dc.id::text AS chunk_id,
            dc.document_id::text,
            d.original_filename AS document_name,
            dc.content,
            dc.page_number,
            ts_rank_cd(to_tsvector('english', dc.content), plainto_tsquery('english', :query_text)) AS score,
            ROW_NUMBER() OVER (
                ORDER BY ts_rank_cd(to_tsvector('english', dc.content), plainto_tsquery('english', :query_text)) DESC
            ) AS rank
        FROM document_chunks dc
        JOIN documents d ON dc.document_id = d.id
        WHERE dc.owner_id = :owner_id
          AND to_tsvector('english', dc.content) @@ plainto_tsquery('english', :query_text)
          {doc_filter}
        ORDER BY score DESC
        LIMIT :top_k
    """)

    sem_result = await db.execute(semantic_sql, params)
    sem_rows = sem_result.mappings().all()

    kw_result = await db.execute(keyword_sql, params)
    kw_rows = kw_result.mappings().all()

    # Reciprocal Rank Fusion
    rrf_scores: dict[str, dict] = {}

    for row in sem_rows:
        cid = row["chunk_id"]
        if cid not in rrf_scores:
            rrf_scores[cid] = {
                "chunk_id": cid,
                "document_id": row["document_id"],
                "document_name": row["document_name"],
                "content": row["content"],
                "page_number": row["page_number"],
                "rrf": 0.0,
                "semantic_rank": None,
                "keyword_rank": None,
            }
        rrf_scores[cid]["rrf"] += SEMANTIC_WEIGHT * (1.0 / (RRF_K + row["rank"]))
        rrf_scores[cid]["semantic_rank"] = row["rank"]

    for row in kw_rows:
        cid = row["chunk_id"]
        if cid not in rrf_scores:
            rrf_scores[cid] = {
                "chunk_id": cid,
                "document_id": row["document_id"],
                "document_name": row["document_name"],
                "content": row["content"],
                "page_number": row["page_number"],
                "rrf": 0.0,
                "semantic_rank": None,
                "keyword_rank": None,
            }
        rrf_scores[cid]["rrf"] += KEYWORD_WEIGHT * (1.0 / (RRF_K + row["rank"]))
        rrf_scores[cid]["keyword_rank"] = row["rank"]

    ranked = sorted(rrf_scores.values(), key=lambda x: x["rrf"], reverse=True)[:top_k]

    return [
        SearchResult(
            chunk_id=r["chunk_id"],
            document_id=r["document_id"],
            document_name=r["document_name"],
            content=r["content"],
            page_number=r["page_number"],
            score=round(r["rrf"], 4),
            semantic_rank=r["semantic_rank"],
            keyword_rank=r["keyword_rank"],
        )
        for r in ranked
    ]
