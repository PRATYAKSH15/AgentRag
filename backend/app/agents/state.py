from typing import TypedDict, Optional, Any
import uuid


class AgentState(TypedDict):
    # Input
    query: str
    user_id: str
    document_ids: Optional[list[str]]
    conversation_id: Optional[str]

    # Planner output
    sub_questions: list[str]
    search_queries: list[str]

    # Retriever output
    retrieved_chunks: list[dict]
    retrieval_iteration: int

    # Analyst output
    findings: list[dict]
    quality_score: float
    analysis_summary: str

    # Writer output
    final_answer: str
    citations: list[dict]

    # Control
    error: Optional[str]
    agent_steps: list[dict]
