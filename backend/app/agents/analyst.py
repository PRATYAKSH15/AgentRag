import time
import json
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
        temperature=0.1,
    )


async def analyst_node(state: AgentState) -> dict:
    start = time.time()
    query = state["query"]
    sub_questions = state.get("sub_questions", [query])
    chunks = state.get("retrieved_chunks", [])

    if not chunks:
        return {
            "findings": [],
            "quality_score": 0.0,
            "analysis_summary": "No relevant content found in documents",
            "agent_steps": state.get("agent_steps", []) + [{
                "agent": "analyst",
                "status": "completed",
                "summary": "No chunks to analyze",
                "duration_ms": 0,
            }],
        }

    context = "\n\n".join(
        f"[Chunk {i+1}] (Doc: {c['document_name']}, Page: {c.get('page_number', 'N/A')})\n{c['content']}"
        for i, c in enumerate(chunks[:12])
    )

    prompt = f"""You are a research analyst. Analyze these document chunks to answer the research questions.

ORIGINAL QUERY: {query}

SUB-QUESTIONS:
{chr(10).join(f"- {q}" for q in sub_questions)}

DOCUMENT CHUNKS:
{context}

Respond ONLY with valid JSON (no markdown, no code blocks):
{{
  "findings": [
    {{
      "sub_question": "the sub-question this addresses",
      "finding": "specific finding from the documents",
      "chunk_refs": [1, 3],
      "confidence": 0.8
    }}
  ],
  "quality_score": 0.75,
  "analysis_summary": "Brief summary of what was found"
}}

Rules:
- quality_score is 0.0-1.0 based on how well chunks answer the query
- chunk_refs are 1-indexed references to the chunks above
- Be specific and cite evidence from the chunks
- If chunks don't answer the query well, set quality_score < 0.4"""

    try:
        llm = _get_llm()
        response = await llm.ainvoke([HumanMessage(content=prompt)])
        content = response.content.strip()
        if content.startswith("```"):
            content = content.split("```")[1]
            if content.startswith("json"):
                content = content[4:]
        parsed = json.loads(content)
        findings = parsed.get("findings", [])
        quality_score = float(parsed.get("quality_score", 0.5))
        analysis_summary = parsed.get("analysis_summary", "Analysis complete")
    except Exception as e:
        logger.error("analyst.error", error=str(e))
        findings = []
        quality_score = 0.3
        analysis_summary = f"Analysis encountered an error: {str(e)[:100]}"

    duration_ms = int((time.time() - start) * 1000)
    step = {
        "agent": "analyst",
        "status": "completed",
        "summary": f"Found {len(findings)} findings, quality score: {quality_score:.2f}",
        "duration_ms": duration_ms,
    }

    return {
        "findings": findings,
        "quality_score": quality_score,
        "analysis_summary": analysis_summary,
        "agent_steps": state.get("agent_steps", []) + [step],
    }
