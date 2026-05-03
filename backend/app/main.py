from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pathlib import Path

from app.core.config import settings
from app.core.logging import setup_logging
from app.core.database import init_db
from app.core.redis import close_redis
from app.api.routes import auth, documents, chat, search, health
import structlog

setup_logging()
logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("app.starting", env=settings.APP_ENV)
    await init_db()
    # Ensure upload dir exists
    Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    logger.info("app.ready")
    yield
    logger.info("app.shutting_down")
    await close_redis()


app = FastAPI(
    title=settings.APP_NAME,
    description="AI Research Agent Platform with multi-agent RAG pipeline",
    version="1.0.0",
    docs_url="/docs" if settings.APP_ENV != "production" else None,
    redoc_url="/redoc" if settings.APP_ENV != "production" else None,
    lifespan=lifespan,
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Type"],
)

# Routes
PREFIX = settings.API_V1_PREFIX
app.include_router(health.router, prefix=PREFIX)
app.include_router(auth.router, prefix=PREFIX)
app.include_router(documents.router, prefix=PREFIX)
app.include_router(chat.router, prefix=PREFIX)
app.include_router(search.router, prefix=PREFIX)


@app.get("/")
async def root():
    return {"name": settings.APP_NAME, "version": "1.0.0", "docs": "/docs"}
