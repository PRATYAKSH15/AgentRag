import time
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_core.messages import HumanMessage
from app.agents.state import AgentState
from app.core.config import settings
import structlog

logger = structlog.get_logger()


def _get_llm() -> ChatGoogleGenerativeAI:
    return ChatGoogleGenerativeAI(
        model=settings.GEMINI_MODEL,
        google_api_key=settings.GOOGLE_API_KEY,
        temperature=0.3,
    )


async def writer_node(state: AgentState) -> dict:
    start = time.time()
    query = state["query"]
    findings = state.get("findings", [])
    chunks = state.get("retrieved_chunks", [])
    analysis_summary = state.get("analysis_summary", "")

    if not chunks:
        return {
            "final_answer": "I couldn't find relevant information in your documents to answer this question. Please make sure you have uploaded relevant documents.",
            "citations": [],
            "agent_steps": state.get("agent_steps", []) + [{
                "agent": "writer",
                "status": "completed",
                "summary": "Generated fallback response (no chunks found)",
                "duration_ms": 0,
            }],
        }

    context = "\n\n".join(
        f"[Chunk {i+1}] (Doc: {c['document_name']}, Page: {c.get('page_number', 'N/A')})\n{c['content']}"
        for i, c in enumerate(chunks[:12])
    )

    findings_text = "\n".join(
        f"- {f.get('finding', '')} (refs: {f.get('chunk_refs', [])})"
        for f in findings
    ) if findings else "No structured findings available."

    prompt = f"""You are a research writer. Write a comprehensive, well-structured answer based on the research findings.

QUERY: {query}

RESEARCH FINDINGS:
{findings_text}

DOCUMENT CHUNKS:
{context}

ANALYSIS SUMMARY: {analysis_summary}

Write a detailed answer that:
1. Directly addresses the query
2. Cites sources using [Chunk X] notation where X is the chunk number
3. Is well-structured with clear paragraphs
4. Synthesizes information from multiple chunks when relevant
5. Notes any limitations or gaps in the available information

Write the answer in markdown format. Be thorough but concise."""

    try:
        llm = _get_llm()
        response = await llm.ainvoke([HumanMessage(content=prompt)])
        final_answer = response.content.strip()
    except Exception as e:
        logger.error("writer.error", error=str(e))
        final_answer = f"Error generating response: {str(e)[:200]}"

    # Build citations from referenced chunks
    citations = []
    cited_indices = set()
    for finding in findings:
        for ref in finding.get("chunk_refs", []):
            cited_indices.add(ref - 1)  # Convert to 0-indexed

    # Also extract [Chunk X] references from the answer
    import re
    for match in re.finditer(r'\[Chunk (\d+)\]', final_answer):
        idx = int(match.group(1)) - 1
        if 0 <= idx < len(chunks):
            cited_indices.add(idx)

    for idx in sorted(cited_indices):
        if idx < len(chunks):
            c = chunks[idx]
            citations.append({
                "chunk_id": c["chunk_id"],
                "document_id": c["document_id"],
                "document_name": c["document_name"],
                "page_number": c.get("page_number"),
                "content_preview": c["content"][:200] + "..." if len(c["content"]) > 200 else c["content"],
                "relevance_score": round(c.get("score", 0.0), 4),
            })

    duration_ms = int((time.time() - start) * 1000)
    step = {
        "agent": "writer",
        "status": "completed",
        "summary": f"Generated answer with {len(citations)} citations",
        "duration_ms": duration_ms,
    }

    return {
        "final_answer": final_answer,
        "citations": citations,
        "agent_steps": state.get("agent_steps", []) + [step],
    }
