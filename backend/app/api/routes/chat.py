import uuid
import json
from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update
from app.core.database import get_db
from app.middleware.auth import get_current_user
from app.middleware.rate_limit import rate_limiter
from app.models.models import User, Conversation, Message
from app.schemas.schemas import (
    ChatRequest, ChatResponse, MessageResponse,
    ConversationResponse, ConversationDetailResponse,
)
from app.agents import orchestrator
import structlog

logger = structlog.get_logger()
router = APIRouter(prefix="/chat", tags=["chat"])


async def _get_or_create_conversation(
    conversation_id: uuid.UUID | None,
    user_id: uuid.UUID,
    query: str,
    db: AsyncSession,
) -> Conversation:
    if conversation_id:
        result = await db.execute(
            select(Conversation).where(
                Conversation.id == conversation_id,
                Conversation.owner_id == user_id,
            )
        )
        conv = result.scalar_one_or_none()
        if not conv:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
        return conv

    title = query[:80] + "..." if len(query) > 80 else query
    conv = Conversation(owner_id=user_id, title=title)
    db.add(conv)
    await db.commit()
    await db.refresh(conv)
    return conv


@router.post("", response_model=ChatResponse, dependencies=[Depends(rate_limiter)])
async def chat(
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatResponse:
    conv = await _get_or_create_conversation(
        payload.conversation_id, current_user.id, payload.query, db
    )

    # Save user message
    user_msg = Message(
        conversation_id=conv.id,
        role="user",
        content=payload.query,
    )
    db.add(user_msg)
    await db.commit()

    # Run agent pipeline
    doc_ids = [str(d) for d in payload.document_ids] if payload.document_ids else None
    result = await orchestrator.run(
        query=payload.query,
        user_id=str(current_user.id),
        document_ids=doc_ids,
        conversation_id=str(conv.id),
    )

    # Save assistant message
    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=result.get("final_answer", ""),
        citations=result.get("citations", []),
        agent_trace=result.get("agent_steps", []),
    )
    db.add(assistant_msg)

    # Update conversation timestamp
    conv.title = payload.query[:80] if not payload.conversation_id else conv.title
    await db.commit()
    await db.refresh(assistant_msg)

    from app.schemas.schemas import Citation, AgentStep
    citations = [Citation(**c) for c in result.get("citations", [])]
    steps = [AgentStep(**s) for s in result.get("agent_steps", [])]

    return ChatResponse(
        conversation_id=conv.id,
        message=MessageResponse.model_validate(assistant_msg),
        citations=citations,
        agent_trace=steps,
    )


@router.post("/stream", dependencies=[Depends(rate_limiter)])
async def chat_stream(
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    conv = await _get_or_create_conversation(
        payload.conversation_id, current_user.id, payload.query, db
    )

    user_msg = Message(
        conversation_id=conv.id,
        role="user",
        content=payload.query,
    )
    db.add(user_msg)
    await db.commit()

    doc_ids = [str(d) for d in payload.document_ids] if payload.document_ids else None
    conv_id = str(conv.id)

    async def event_generator():
        citations_acc = []
        answer_acc = []
        steps_acc = []

        # Send conversation ID first
        yield f"event: start\ndata: {json.dumps({'conversation_id': conv_id})}\n\n"

        async for event_str in orchestrator.stream_optimized(
            query=payload.query,
            user_id=str(current_user.id),
            document_ids=doc_ids,
            conversation_id=conv_id,
        ):
            yield event_str
            # Parse for accumulation
            try:
                lines = event_str.strip().split("\n")
                event_type = lines[0].replace("event: ", "")
                data_line = lines[1].replace("data: ", "")
                data = json.loads(data_line)
                if event_type == "citation":
                    citations_acc.append(data)
                elif event_type == "answer":
                    answer_acc.append(data.get("content", ""))
                elif event_type == "agent_step":
                    steps_acc.append(data)
            except Exception:
                pass

        # Save assistant message after streaming
        from app.core.database import AsyncSessionLocal
        async with AsyncSessionLocal() as save_db:
            final_answer = "".join(answer_acc)
            assistant_msg = Message(
                conversation_id=uuid.UUID(conv_id),
                role="assistant",
                content=final_answer,
                citations=citations_acc,
                agent_trace=steps_acc,
            )
            save_db.add(assistant_msg)
            await save_db.commit()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/conversations", response_model=list[ConversationResponse])
async def list_conversations(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ConversationResponse]:
    result = await db.execute(
        select(Conversation)
        .where(Conversation.owner_id == current_user.id)
        .order_by(Conversation.updated_at.desc())
    )
    convs = result.scalars().all()
    return [ConversationResponse.model_validate(c) for c in convs]


@router.get("/conversations/{conversation_id}", response_model=ConversationDetailResponse)
async def get_conversation(
    conversation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationDetailResponse:
    result = await db.execute(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.owner_id == current_user.id,
        )
    )
    conv = result.scalar_one_or_none()
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")

    msg_result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
    )
    messages = msg_result.scalars().all()

    return ConversationDetailResponse(
        id=conv.id,
        title=conv.title,
        messages=[MessageResponse.model_validate(m) for m in messages],
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    result = await db.execute(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.owner_id == current_user.id,
        )
    )
    conv = result.scalar_one_or_none()
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    await db.delete(conv)
    await db.commit()
