import time
import uuid
from typing import Optional
from app.agents.state import AgentState
from app.core.database import AsyncSessionLocal
from app.services.retrieval_service import hybrid_search
import structlog

logger = structlog.get_logger()


async def retriever_node(state: AgentState) -> dict:
    start = time.time()
    search_queries = state.get("search_queries", [state["query"]])
    user_id = uuid.UUID(state["user_id"])
    doc_ids = [uuid.UUID(d) for d in state["document_ids"]] if state.get("document_ids") else None
    iteration = state.get("retrieval_iteration", 0)

    all_chunks: dict[str, dict] = {}

    async with AsyncSessionLocal() as db:
        for query in search_queries:
            try:
                results = await hybrid_search(
                    query=query,
                    owner_id=user_id,
                    db=db,
                    document_ids=doc_ids,
                    top_k=8,
                )
                for r in results:
                    if r.chunk_id not in all_chunks:
                        all_chunks[r.chunk_id] = {
                            "chunk_id": r.chunk_id,
                            "document_id": r.document_id,
                            "document_name": r.document_name,
                            "content": r.content,
                            "page_number": r.page_number,
                            "score": r.score,
                        }
                    else:
                        # Keep highest score on deduplication
                        if r.score > all_chunks[r.chunk_id]["score"]:
                            all_chunks[r.chunk_id]["score"] = r.score
            except Exception as e:
                logger.error("retriever.search_failed", query=query, error=str(e))

    sorted_chunks = sorted(all_chunks.values(), key=lambda x: x["score"], reverse=True)[:15]
    duration_ms = int((time.time() - start) * 1000)
    step = {
        "agent": "retriever",
        "status": "completed",
        "summary": f"Retrieved {len(sorted_chunks)} unique chunks across {len(search_queries)} queries (iteration {iteration + 1})",
        "duration_ms": duration_ms,
    }

    return {
        "retrieved_chunks": sorted_chunks,
        "retrieval_iteration": iteration + 1,
        "agent_steps": state.get("agent_steps", []) + [step],
    }
