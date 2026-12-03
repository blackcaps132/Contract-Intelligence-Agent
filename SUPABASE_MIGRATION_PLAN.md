# Supabase Single-Vendor Migration Plan

This document outlines the phased migration of **Contract Intelligence Agent** from local storage (`SQLite`, `ChromaDB`, and local disk `uploads/`) to a unified **Supabase** backend (**PostgreSQL** + **`pgvector`** + **Supabase Storage**).

---

## Architecture Overview

| Layer | Current (Local) | Target (Supabase) |
| :--- | :--- | :--- |
| **Relational DB** | SQLite (`backend/data/contracts.db`) | Supabase PostgreSQL |
| **Vector Store (RAG)** | Local ChromaDB (`backend/data/chroma_db/`) | Supabase PostgreSQL + `pgvector` extension |
| **Uploaded Files** | Local Disk (`backend/data/uploads/`) | Supabase Storage (`contract-uploads` bucket) |
| **DOCX Exports** | In-memory `StreamingResponse` | Unchanged (no persistent storage needed) |
| **Frontend State** | Backend API only (no browser storage) | Unchanged |

---

## Phase 0: Supabase Project Setup & Environment Configuration

### 0.1 Create & Configure Supabase Project
1. Create a new project in the [Supabase Dashboard](https://supabase.com/dashboard) (Free tier: 500 MB Postgres, 1 GB Storage).
2. Enable **`pgvector`**:
   - Go to **Database → Extensions**, search for `vector`, and enable it (or run `CREATE EXTENSION IF NOT EXISTS vector;` in the SQL Editor).
3. Create a private Storage bucket:
   - Go to **Storage → New Bucket**, name it `contract-uploads`, and keep it **Private** (accessed server-side via the `service_role` key).
4. Collect your credentials from **Project Settings**:
   - **Database → Connection string (URI)** (use the **Transaction Pooler** or **Session Pooler** URI for IPv4 compatibility).
   - **API → Project URL** (`SUPABASE_URL`) and **`service_role` key** (`SUPABASE_SERVICE_ROLE_KEY`).

### 0.2 Update Dependencies & Environment Variables
1. Update `backend/requirements.txt`:
   - Add:
     - `psycopg[binary,pool]>=3.1.0` (PostgreSQL driver + connection pooling)
     - `pgvector>=0.3.0` (Python helper for `pgvector` types)
     - `supabase>=2.0.0` (Supabase Python SDK for Storage)
   - Keep `chromadb` temporarily until Phase 4 cleanup.
2. Update `.env` and `backend/.env.example`:
   ```env
   # --- Supabase Configuration ---
   SUPABASE_URL=https://<your-project-ref>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
   SUPABASE_DB_URL=postgresql://postgres.<your-project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
   SUPABASE_STORAGE_BUCKET=contract-uploads
   ```
3. Update `backend/app/config.py` to load `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, and `SUPABASE_STORAGE_BUCKET`.

---

## Phase 1: Relational Database Migration (SQLite → Supabase Postgres)

### 1.1 Create PostgreSQL Schema
Run the following DDL in the Supabase **SQL Editor** (preserving the exact table names, columns, and `ON DELETE CASCADE` relationships from `backend/app/database.py`):

```sql
-- 1. Contracts master table
CREATE TABLE IF NOT EXISTS contracts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    counterparty TEXT NOT NULL,
    contract_type TEXT NOT NULL,
    current_version TEXT NOT NULL DEFAULT 'v1.0',
    status TEXT NOT NULL DEFAULT 'Active',
    checklist_score TEXT DEFAULT 'Pending Analysis',
    checklist_json TEXT DEFAULT '[]',
    risk_flags_json TEXT DEFAULT '[]',
    metadata_json TEXT DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Contract versions table (Git-style Commits)
CREATE TABLE IF NOT EXISTS contract_versions (
    version_id TEXT PRIMARY KEY,
    contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
    version_tag TEXT NOT NULL,
    author_name TEXT NOT NULL,
    commit_message TEXT NOT NULL,
    full_content TEXT NOT NULL,
    changelog_summary TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Clause diffs table
CREATE TABLE IF NOT EXISTS version_diffs (
    id TEXT PRIMARY KEY,
    version_id TEXT NOT NULL REFERENCES contract_versions (version_id) ON DELETE CASCADE,
    section_number TEXT NOT NULL,
    section_title TEXT NOT NULL,
    before_text TEXT NOT NULL,
    after_text TEXT NOT NULL,
    rationale TEXT NOT NULL
);

-- 4. Chat sessions table
CREATE TABLE IF NOT EXISTS chat_sessions (
    session_id TEXT PRIMARY KEY,
    contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Chat messages table
CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES chat_sessions (session_id) ON DELETE CASCADE,
    sender TEXT NOT NULL,
    text TEXT NOT NULL,
    query_type TEXT DEFAULT 'QUESTION',
    citations_json TEXT DEFAULT '[]',
    conflict_report_json TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Helpful indexes for common lookups
CREATE INDEX IF NOT EXISTS idx_contract_versions_contract_id ON contract_versions (contract_id);
CREATE INDEX IF NOT EXISTS idx_version_diffs_version_id ON version_diffs (version_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_contract_id ON chat_sessions (contract_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session_id ON chat_messages (session_id);
```

> **Note:** Keeping `*_json` columns as `TEXT` initially minimizes changes in existing Python code that already calls `json.loads(...)` / `json.dumps(...)`. You can optionally convert them to `JSONB` later.

### 1.2 Refactor `backend/app/database.py`
1. Replace `sqlite3` with `psycopg_pool.ConnectionPool` using `SUPABASE_DB_URL` and `row_factory=psycopg.rows.dict_row`.
   - Using `dict_row` ensures existing `row["column_name"]` dictionary-style access continues working without rewriting row parsing.
2. Keep the `get_db()` context manager signature (`with get_db() as conn:`) so all callers keep the same interface:
   - Acquire a connection from the pool, commit on exit, rollback on exception, and return it to the pool.
3. Register `pgvector` on pooled connections (`register_vector(conn)`) so Phase 2 can share the same pool.
4. Update `init_db()` to either execute `CREATE TABLE IF NOT EXISTS ...` idempotently or verify connectivity (since the schema is managed in Postgres).

### 1.3 Update SQL Queries Across All Call Sites
Replace SQLite `?` parameter placeholders with Postgres `%s` placeholders (and any SQLite-specific SQL such as `CURRENT_TIMESTAMP` / `datetime('now')` if used) in the following files:
- `backend/app/api/routes.py`
- `backend/app/graphs/analysis_graph.py`
- `backend/app/services/amendment_service.py`
- `backend/app/services/export_service.py`
- `backend/app/services/vector_service.py`
- `backend/app/services/version_service.py`
- `backend/seed_data.py`

### 1.4 Migrate Existing Data from `contracts.db`
1. Write a one-time migration script (e.g., `backend/scripts/migrate_sqlite_to_postgres.py`) that:
   - Reads all rows from `backend/data/contracts.db` in foreign-key order:
     1. `contracts`
     2. `contract_versions`
     3. `version_diffs`
     4. `chat_sessions`
     5. `chat_messages`
   - Inserts them into Supabase Postgres using `ON CONFLICT DO NOTHING` for idempotency.
2. Verify row counts match between `contracts.db` and Supabase Postgres.

---

## Phase 2: Vector Store Migration (ChromaDB → Supabase `pgvector`)

### 2.1 Choose an Embedding Strategy
ChromaDB currently uses its built-in local ONNX `all-MiniLM-L6-v2` model (384 dimensions). `pgvector` stores vectors only—it does not auto-embed text—so choose one of:
- **Option A (Recommended — Cloud API, zero local ML runtime):** Use `GoogleGenerativeAIEmbeddings` from `langchain-google-genai` (already in `requirements.txt`) with `EMBEDDING_MODEL` (`models/text-embedding-004`, **768 dimensions**).
- **Option B (Local CPU):** Use `sentence-transformers` (`all-MiniLM-L6-v2`, **384 dimensions**) to keep embeddings free of API quota, at the cost of a heavier Python dependency.

### 2.2 Create the `pgvector` Table & Index
Run in Supabase **SQL Editor** (adjust `vector(768)` to `vector(384)` if using Option B):

```sql
CREATE TABLE IF NOT EXISTS contract_clause_embeddings (
    id TEXT PRIMARY KEY,
    contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
    contract_title TEXT NOT NULL,
    section_title TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding vector(768) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Fast cosine similarity search index
CREATE INDEX IF NOT EXISTS idx_clause_embeddings_hnsw
    ON contract_clause_embeddings
    USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_clause_embeddings_contract_id
    ON contract_clause_embeddings (contract_id);
```

> **Bonus:** Because `contract_id` has `ON DELETE CASCADE`, deleting a contract automatically removes its embeddings too.

### 2.3 Refactor `backend/app/services/vector_service.py`
Keep the public function signatures unchanged so callers (`routes.py`, `qa_conflict_graph.py`, `conflict_service.py`, `version_service.py`, `index_contracts.py`) require **zero changes**:

1. **Embedding helper:** Add `embed_texts(texts: List[str]) -> List[List[float]]` and `embed_query(query: str) -> List[float]` using your chosen embedding model.
2. **`index_contract(contract_id, title, content) -> int`:**
   - Keep `parse_contract_sections(content)` and `chunk_section_text(...)` as-is.
   - Inside a `with get_db() as conn:` transaction:
     - `DELETE FROM contract_clause_embeddings WHERE contract_id = %s`
     - Batch-embed all chunks and `INSERT` them into `contract_clause_embeddings`.
3. **`query_contract_clauses(contract_id, query, top_k=4) -> List[Dict[str, Any]]`:**
   - Embed `query` into a vector `q_vec`.
   - Query Postgres using cosine distance (`<=>`):
     ```sql
     SELECT content, section_title, contract_id,
            1 - (embedding <=> %s::vector) AS relevance_score
     FROM contract_clause_embeddings
     WHERE contract_id = %s
     ORDER BY embedding <=> %s::vector
     LIMIT %s;
     ```
   - Return the same dictionary shape (`text`, `section_title`, `contract_id`, `relevance_score`).
4. **`index_all_contracts_in_db() -> Dict[str, int]`:**
   - Update only the SQL query if needed (no `?` placeholders are currently used in this function) and call the updated `index_contract`.

### 2.4 Re-Index Existing Contracts
Run the existing indexing script (`backend/index_contracts.py`) or hit `POST /api/contracts/reindex` (if exposed) to populate `contract_clause_embeddings` for all contracts in Postgres.

---

## Phase 3: File Upload Storage Migration (`uploads/` → Supabase Storage)

### 3.1 Create a Storage Helper (`backend/app/services/storage_service.py`)
Create a small wrapper around the `supabase` Python client:
- Initialize `create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)`.
- `upload_contract_file(object_path: str, data: bytes, content_type: str) -> str`:
  - Uploads to `SUPABASE_STORAGE_BUCKET` (`contract-uploads`).
- `get_signed_url(object_path: str, expires_in: int = 3600) -> str` (optional, for downloading the original uploaded file).
- `delete_contract_file(object_path: str)` (optional, for cleanup on contract deletion).

### 3.2 Update Upload Endpoint in `backend/app/api/routes.py`
Currently, `routes.py` (lines 503–519) writes to `backend/data/uploads/` and passes the path to `extract_text_from_file(file_path)`.
1. Validate extension and 30 MB size limit as before.
2. Parse text without leaving files on disk:
   - Write `content` to a `tempfile.NamedTemporaryFile(suffix=suffix, delete=False)` and delete it in a `finally:` block immediately after `extract_text_from_file(...)` completes (or update `parser_service.py` to accept `BytesIO`).
3. Upload `content` to Supabase Storage at path `f"{contract_id}/{safe_filename}"`.
4. Save `"storage_path": f"{contract_id}/{safe_filename}"` inside `contracts.metadata_json`.

### 3.3 Migrate Existing Local Uploads
Upload any existing files in `backend/data/uploads/` (such as `90571960_sample_logistics_sla.docx`) to the `contract-uploads` bucket if you want them preserved in the cloud.

---

## Phase 4: Cleanup, Verification & Free-Tier Guardrails

### 4.1 Remove Local Storage Dependencies
1. Remove `chromadb` from `backend/requirements.txt`.
2. Remove `CHROMA_DIR` and `DB_PATH` from `backend/app/config.py` (and `CHROMA_PERSIST_DIR` / `SQLITE_DB_PATH` from `.env.example`).
3. Archive or delete `backend/data/contracts.db`, `backend/data/chroma_db/`, and `backend/data/uploads/` once verified.

### 4.2 End-to-End Verification Checklist
- [ ] **Startup:** `uvicorn` starts cleanly and `init_db()` / pool connects to Supabase Postgres.
- [ ] **Upload & Parse:** Uploading a `.pdf` or `.docx` stores the binary in Supabase Storage, inserts `contracts` + `contract_versions` (`v1.0`) in Postgres, and inserts embeddings in `contract_clause_embeddings`.
- [ ] **RAG Q&A & Conflict Check:** Asking a question in the viewer retrieves relevant clauses via `pgvector` cosine similarity and returns citations.
- [ ] **Amendment & Versioning:** Proposing and committing an amendment creates a new `contract_versions` row, `version_diffs` rows, and re-indexes embeddings for that `contract_id`.
- [ ] **Export:** Downloading `.docx` via `GET /api/contracts/{contract_id}/export` succeeds from Postgres data.
- [ ] **Cascade Delete:** Deleting a test contract in `contracts` cascades to `contract_versions`, `version_diffs`, `chat_sessions`, `chat_messages`, and `contract_clause_embeddings`.

### 4.3 Supabase Free-Tier Limits to Watch
- **Database:** 500 MB (plenty for thousands of contracts + `pgvector` embeddings).
- **Storage:** 1 GB (30 MB max upload size per file).
- **Inactivity Pause:** Free-tier Supabase projects pause after **7 days of inactivity**; waking them takes ~1–2 minutes from the dashboard.
