import os
import uuid
import asyncio
from pathlib import Path
from typing import Optional
from fastapi import UploadFile, HTTPException, status, BackgroundTasks
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update
from app.models.models import Document, DocumentChunk, DocumentStatus
from app.services.embedding_service import embed_documents
from app.core.config import settings
import structlog

logger = structlog.get_logger()

UPLOAD_DIR = Path(settings.UPLOAD_DIR)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _extract_text_from_pdf(path: Path) -> list[tuple[str, int]]:
    """Returns list of (text, page_number)."""
    from pypdf import PdfReader
    reader = PdfReader(str(path))
    pages = []
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        if text.strip():
            pages.append((text, i))
    return pages


def _extract_text_from_docx(path: Path) -> list[tuple[str, int]]:
    from docx import Document as DocxDocument
    doc = DocxDocument(str(path))
    text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
    return [(text, 1)]


def _extract_text_from_txt(path: Path) -> list[tuple[str, int]]:
    text = path.read_text(encoding="utf-8", errors="ignore")
    return [(text, 1)]


def _extract_text_from_csv(path: Path) -> list[tuple[str, int]]:
    import pandas as pd
    df = pd.read_csv(str(path))
    text = df.to_string(index=False)
    return [(text, 1)]


def _extract_text(path: Path, file_type: str) -> list[tuple[str, int]]:
    extractors = {
        "pdf": _extract_text_from_pdf,
        "docx": _extract_text_from_docx,
        "txt": _extract_text_from_txt,
        "csv": _extract_text_from_csv,
    }
    extractor = extractors.get(file_type.lower())
    if not extractor:
        raise ValueError(f"Unsupported file type: {file_type}")
    return extractor(path)


def _chunk_text(text: str, page_number: int) -> list[dict]:
    size = settings.CHUNK_SIZE
    overlap = settings.CHUNK_OVERLAP
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        chunk_text = text[start:end].strip()
        if chunk_text:
            chunks.append({"content": chunk_text, "page_number": page_number})
        if end >= len(text):
            break
        start += size - overlap
    return chunks


async def process_document(document_id: uuid.UUID, file_path: Path, db: AsyncSession) -> None:
    try:
        result = await db.execute(select(Document).where(Document.id == document_id))
        doc = result.scalar_one_or_none()
        if not doc:
            return

        await db.execute(
            update(Document).where(Document.id == document_id)
            .values(status=DocumentStatus.processing)
        )
        await db.commit()

        pages = _extract_text(file_path, doc.file_type)
        raw_chunks = []
        for text, page_num in pages:
            raw_chunks.extend(_chunk_text(text, page_num))

        if not raw_chunks:
            raise ValueError("No text extracted from document")

        texts = [c["content"] for c in raw_chunks]
        embeddings = await embed_documents(texts)

        chunks = []
        for i, (chunk_data, embedding) in enumerate(zip(raw_chunks, embeddings)):
            chunks.append(DocumentChunk(
                document_id=document_id,
                owner_id=doc.owner_id,
                content=chunk_data["content"],
                chunk_index=i,
                page_number=chunk_data["page_number"],
                embedding=embedding,
            ))

        db.add_all(chunks)
        await db.execute(
            update(Document).where(Document.id == document_id)
            .values(status=DocumentStatus.ready, chunk_count=len(chunks))
        )
        await db.commit()
        logger.info("document.processed", doc_id=str(document_id), chunks=len(chunks))

    except Exception as e:
        logger.error("document.processing_failed", doc_id=str(document_id), error=str(e))
        await db.rollback()
        await db.execute(
            update(Document).where(Document.id == document_id)
            .values(status=DocumentStatus.failed, error_message=str(e)[:500])
        )
        await db.commit()


async def upload_document(
    file: UploadFile,
    owner_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    db: AsyncSession,
) -> Document:
    if not file.filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No filename")

    ext = file.filename.rsplit(".", 1)[-1].lower()
    if ext not in settings.ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type. Allowed: {', '.join(settings.ALLOWED_EXTENSIONS)}",
        )

    content = await file.read()
    size_mb = len(content) / (1024 * 1024)
    if size_mb > settings.MAX_FILE_SIZE_MB:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File too large. Max size: {settings.MAX_FILE_SIZE_MB}MB",
        )

    safe_name = f"{uuid.uuid4()}.{ext}"
    file_path = UPLOAD_DIR / safe_name
    file_path.write_bytes(content)

    doc = Document(
        owner_id=owner_id,
        filename=safe_name,
        original_filename=file.filename,
        file_type=ext,
        file_size=len(content),
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)

    # Process in background using a new DB session
    from app.core.database import AsyncSessionLocal
    async def _process():
        async with AsyncSessionLocal() as new_db:
            await process_document(doc.id, file_path, new_db)

    background_tasks.add_task(_process)
    logger.info("document.uploaded", doc_id=str(doc.id), filename=file.filename)
    return doc
