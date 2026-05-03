import json
import asyncio
from typing import AsyncGenerator, Optional
from langgraph.graph import StateGraph, END
from app.agents.state import AgentState
from app.agents.planner import planner_node
from app.agents.retriever import retriever_node
from app.agents.analyst import analyst_node
from app.agents.writer import writer_node
import structlog

logger = structlog.get_logger()

MAX_RETRY_ITERATIONS = 2
QUALITY_THRESHOLD = 0.4


def _should_retry(state: AgentState) -> str:
    quality = state.get("quality_score", 0.0)
    iteration = state.get("retrieval_iteration", 0)
    if quality < QUALITY_THRESHOLD and iteration < MAX_RETRY_ITERATIONS:
        return "retry"
    return "write"


def _build_graph() -> StateGraph:
    graph = StateGraph(AgentState)

    graph.add_node("planner", planner_node)
    graph.add_node("retriever", retriever_node)
    graph.add_node("analyst", analyst_node)
    graph.add_node("writer", writer_node)

    graph.set_entry_point("planner")
    graph.add_edge("planner", "retriever")
    graph.add_edge("retriever", "analyst")
    graph.add_conditional_edges(
        "analyst",
        _should_retry,
        {"retry": "retriever", "write": "writer"},
    )
    graph.add_edge("writer", END)

    return graph.compile()


_compiled_graph = None


def get_graph():
    global _compiled_graph
    if _compiled_graph is None:
        _compiled_graph = _build_graph()
    return _compiled_graph


def _build_initial_state(
    query: str,
    user_id: str,
    document_ids: Optional[list[str]] = None,
    conversation_id: Optional[str] = None,
) -> AgentState:
    return AgentState(
        query=query,
        user_id=user_id,
        document_ids=document_ids,
        conversation_id=conversation_id,
        sub_questions=[],
        search_queries=[],
        retrieved_chunks=[],
        retrieval_iteration=0,
        findings=[],
        quality_score=0.0,
        analysis_summary="",
        final_answer="",
        citations=[],
        error=None,
        agent_steps=[],
    )


async def run(
    query: str,
    user_id: str,
    document_ids: Optional[list[str]] = None,
    conversation_id: Optional[str] = None,
) -> AgentState:
    graph = get_graph()
    initial_state = _build_initial_state(query, user_id, document_ids, conversation_id)
    try:
        result = await graph.ainvoke(initial_state)
        return result
    except Exception as e:
        logger.error("orchestrator.run_failed", error=str(e))
        initial_state["error"] = str(e)
        initial_state["final_answer"] = "An error occurred while processing your request."
        return initial_state


async def stream(
    query: str,
    user_id: str,
    document_ids: Optional[list[str]] = None,
    conversation_id: Optional[str] = None,
) -> AsyncGenerator[str, None]:
    """Yields SSE-formatted event strings."""
    graph = get_graph()
    initial_state = _build_initial_state(query, user_id, document_ids, conversation_id)
    seen_steps: set[int] = set()

    try:
        async for event in graph.astream(initial_state):
            for node_name, node_output in event.items():
                steps = node_output.get("agent_steps", [])
                for i, step in enumerate(steps):
                    if i not in seen_steps:
                        seen_steps.add(i)
                        yield _sse_event("agent_step", step)

        # After graph completes, get the final state
        final = await graph.ainvoke(initial_state)

        for citation in final.get("citations", []):
            yield _sse_event("citation", citation)

        yield _sse_event("answer", {"content": final.get("final_answer", "")})
        yield _sse_event("done", {
            "conversation_id": conversation_id,
            "citations_count": len(final.get("citations", [])),
            "steps_count": len(final.get("agent_steps", [])),
        })

    except Exception as e:
        logger.error("orchestrator.stream_failed", error=str(e))
        yield _sse_event("error", {"message": str(e)})


async def stream_optimized(
    query: str,
    user_id: str,
    document_ids: Optional[list[str]] = None,
    conversation_id: Optional[str] = None,
) -> AsyncGenerator[str, None]:
    """Optimized streaming: run graph once, emit events as nodes complete."""
    graph = get_graph()
    initial_state = _build_initial_state(query, user_id, document_ids, conversation_id)
    emitted_count: int = 0
    final_state = None

    try:
        async for chunk in graph.astream(initial_state, stream_mode="updates"):
            for node_name, updates in chunk.items():
                all_steps = updates.get("agent_steps", [])
                # Only emit steps we haven't emitted yet (list grows with each node)
                for step in all_steps[emitted_count:]:
                    yield _sse_event("agent_step", step)
                    await asyncio.sleep(0)
                emitted_count = len(all_steps)

                if node_name == "writer":
                    final_state = updates

        if final_state:
            for citation in final_state.get("citations", []):
                yield _sse_event("citation", citation)
                await asyncio.sleep(0)

            yield _sse_event("answer", {"content": final_state.get("final_answer", "")})
            yield _sse_event("done", {
                "conversation_id": conversation_id,
                "citations_count": len(final_state.get("citations", [])),
            })
        else:
            yield _sse_event("error", {"message": "No output from agent pipeline"})

    except Exception as e:
        logger.error("orchestrator.stream_optimized_failed", error=str(e))
        yield _sse_event("error", {"message": str(e)})


def _sse_event(event_type: str, data: dict) -> str:
    return f"event: {event_type}\ndata: {json.dumps(data)}\n\n"
