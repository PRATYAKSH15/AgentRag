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


async def planner_node(state: AgentState) -> dict:
    start = time.time()
    query = state["query"]

    prompt = f"""You are a research planning agent. Analyze this query and decompose it into sub-questions and search queries.

Query: {query}

Respond ONLY with valid JSON (no markdown, no code blocks):
{{
  "sub_questions": ["question1", "question2", "question3"],
  "search_queries": ["search1", "search2", "search3"]
}}

Rules:
- Generate 2-4 sub_questions that break down the main query
- Generate 2-4 search_queries optimized for document retrieval
- Keep each item concise (under 100 chars)
- Focus on extracting specific facts and insights"""

    try:
        llm = _get_llm()
        response = await llm.ainvoke([HumanMessage(content=prompt)])
        content = response.content.strip()
        # Strip markdown code blocks if present
        if content.startswith("```"):
            content = content.split("```")[1]
            if content.startswith("json"):
                content = content[4:]
        parsed = json.loads(content)
        sub_questions = parsed.get("sub_questions", [query])
        search_queries = parsed.get("search_queries", [query])
    except Exception as e:
        logger.error("planner.error", error=str(e))
        sub_questions = [query]
        search_queries = [query]

    duration_ms = int((time.time() - start) * 1000)
    step = {
        "agent": "planner",
        "status": "completed",
        "summary": f"Decomposed into {len(sub_questions)} sub-questions and {len(search_queries)} search queries",
        "duration_ms": duration_ms,
    }

    return {
        "sub_questions": sub_questions,
        "search_queries": search_queries,
        "agent_steps": state.get("agent_steps", []) + [step],
    }
