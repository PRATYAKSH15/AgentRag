# AgentRAG — AI Research Agent Platform

A production-grade full-stack platform where users upload documents and ask questions answered by a multi-agent AI pipeline with real-time streaming and cited responses.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 14 (App Router), TypeScript, TailwindCSS, Zustand, React Markdown |
| Backend | FastAPI, Python 3.11, Pydantic v2, SQLAlchemy async |
| AI/Agents | LangGraph, LangChain, **Google Gemini 2.0 Flash** (free) |
| Embeddings | **Gemini text-embedding-004** (768-dim, free) |
| Database | PostgreSQL 16 + pgvector |
| Cache | Redis |
| Auth | JWT (access + refresh), bcrypt, RBAC |
| Deploy | Render (backend) + Vercel (frontend) |

## Features

- **Multi-agent RAG pipeline**: Planner → Retriever → Analyst → Writer
- **Hybrid search**: pgvector cosine similarity + PostgreSQL BM25 with Reciprocal Rank Fusion
- **Real-time SSE streaming**: Agent steps, citations, and answer stream live to the browser
- **Document processing**: PDF (pypdf), DOCX (python-docx), TXT, CSV
- **JWT auth**: Access token (30min) + refresh token (7 days), auto-refresh on frontend
- **Rate limiting**: Redis sliding window per user/IP
- **Dark UI**: Tailwind dark theme with brand-blue accents

## Quick Start

```bash
# 1. Clone
git clone <your-repo>
cd agentrag

# 2. Backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env
# Edit .env — add GOOGLE_API_KEY and DATABASE_URL
alembic upgrade head
uvicorn app.main:app --reload

# 3. Frontend (new terminal)
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local
npm run dev
```

Open http://localhost:3000

## Environment Variables

See [`.env.example`](.env.example) for all required variables.

The only mandatory external key is `GOOGLE_API_KEY` — get it free at https://aistudio.google.com/apikey

## Deployment

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for Render + Vercel deployment steps.

## Project Structure

```
agentrag/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, lifespan, CORS
│   │   ├── core/                # Config, DB, Redis, security, logging
│   │   ├── models/models.py     # SQLAlchemy ORM (pgvector Vector column)
│   │   ├── schemas/schemas.py   # Pydantic request/response models
│   │   ├── middleware/          # JWT auth, Redis rate limiter
│   │   ├── services/            # Auth, document processing, embeddings, retrieval
│   │   ├── agents/              # LangGraph: planner, retriever, analyst, writer
│   │   └── api/routes/          # auth, documents, chat, search, health
│   ├── alembic/                 # DB migrations
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── app/                 # Next.js App Router pages
│       ├── lib/api.ts           # Axios + SSE streaming
│       ├── store/index.ts       # Zustand stores
│       └── types/index.ts       # TypeScript interfaces
├── .env.example
└── docs/DEPLOYMENT.md
```

## Agent Pipeline

```
Query → Planner → Retriever → Analyst → (retry if low quality) → Writer → Cited Answer
```

Each agent uses `gemini-2.0-flash` via LangChain's `ChatGoogleGenerativeAI`. The shared `AgentState` TypedDict flows through the LangGraph `StateGraph`.

## License

MIT
