# AgentRAG — Deployment Guide

## Prerequisites

- [Render](https://render.com) account (backend + database + Redis)
- [Vercel](https://vercel.com) account (frontend)
- Google API key from [Google AI Studio](https://aistudio.google.com/apikey) (free)

---

## 1. Backend on Render

### 1.1 Create PostgreSQL Database

1. Render Dashboard → **New → PostgreSQL**
2. Name: `agentrag-db`, Version: **16**, Plan: Free
3. After creation, copy **Internal Database URL**
4. Enable pgvector: In the Render PostgreSQL shell, run:
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   ```

### 1.2 Create Redis Instance

1. Render Dashboard → **New → Redis**
2. Name: `agentrag-redis`, Plan: Free
3. Copy the **Internal Redis URL**

### 1.3 Deploy Web Service

1. Render Dashboard → **New → Web Service**
2. Connect your GitHub repo
3. Settings:
   - **Name**: `agentrag-api`
   - **Root Directory**: `backend`
   - **Runtime**: Python 3
   - **Build Command**: `pip install -r requirements.txt && alembic upgrade head`
   - **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Plan**: Free (or Starter for better performance)

4. **Environment Variables** (add all of these):
   ```
   APP_ENV=production
   SECRET_KEY=<generate with: python -c "import secrets; print(secrets.token_hex(32))">
   DATABASE_URL=<Internal PostgreSQL URL — replace postgres:// with postgresql+asyncpg://>
   REDIS_URL=<Internal Redis URL>
   GOOGLE_API_KEY=<your Google AI Studio key>
   FRONTEND_URL=https://your-vercel-app.vercel.app
   ALLOWED_ORIGINS=https://your-vercel-app.vercel.app
   ACCESS_TOKEN_EXPIRE_MINUTES=30
   REFRESH_TOKEN_EXPIRE_DAYS=7
   UPLOAD_DIR=/opt/render/project/src/uploads
   MAX_FILE_SIZE_MB=50
   ```

> **Note on DATABASE_URL**: Render PostgreSQL gives `postgres://...`. Change to `postgresql+asyncpg://...`

### 1.4 Run Migrations

After the service is deployed, in Render's Shell tab:
```bash
alembic upgrade head
```

---

## 2. Frontend on Vercel

### 2.1 Deploy

1. Vercel Dashboard → **New Project** → Import your GitHub repo
2. **Framework Preset**: Next.js
3. **Root Directory**: `frontend`
4. **Environment Variables**:
   ```
   NEXT_PUBLIC_API_URL=https://agentrag-api.onrender.com
   ```
5. Click **Deploy**

### 2.2 After deployment

Copy your Vercel URL (e.g. `https://agentrag.vercel.app`) and go back to Render to update:
- `FRONTEND_URL=https://agentrag.vercel.app`
- `ALLOWED_ORIGINS=https://agentrag.vercel.app`

Trigger a redeploy of the backend.

---

## 3. Local Development

### Backend

```bash
# Create and activate virtual environment
cd backend
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Copy and fill environment variables
cp ../.env.example .env
# Edit .env with your values

# Run database migrations
alembic upgrade head

# Start the server
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

### Frontend

```bash
cd frontend
npm install

# Create env file
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local

# Start dev server
npm run dev
```

App: http://localhost:3000

---

## 4. Architecture Overview

```
User Browser
    │
    ▼
Vercel (Next.js 14)
    │  REST + SSE
    ▼
Render Web Service (FastAPI)
    │
    ├── PostgreSQL 16 + pgvector (document chunks + embeddings)
    ├── Redis (rate limiting + session cache)
    └── Google Gemini API (LLM + embeddings — FREE)
         ├── gemini-2.0-flash (LLM)
         └── text-embedding-004 (768-dim embeddings)
```

## 5. Agent Pipeline

```
User Query
    │
    ▼
Planner Agent   — Decomposes query into sub-questions
    │
    ▼
Retriever Agent — Hybrid search (pgvector + BM25, RRF fusion)
    │
    ▼
Analyst Agent   — Analyzes chunks, quality score
    │
    ├── quality < 0.4 AND iteration < 2 → retry Retriever
    └── quality ≥ 0.4 → Writer Agent
             │
             ▼
        Cited Answer (SSE streamed to frontend)
```

## 6. Render Free Tier Notes

- Web Service spins down after 15min inactivity (cold start ~30s)
- PostgreSQL: 256MB storage limit
- Redis: 25MB limit

For production use, upgrade to Starter plan ($7/mo each).
