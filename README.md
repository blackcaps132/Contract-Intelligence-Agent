# Contract Intelligence & Versioning Agent

An agentic contract lifecycle copilot built with **FastAPI**, **LangGraph**, **React**, and **Supabase (Postgres + pgvector + Storage)**. It enables legal and procurement teams to ingest contracts, run automated compliance audits, query clauses via vector-grounded Q&A, simulate conflicts, draft plain-English redline amendments, and track Git-style version history with `.docx` exports and rollback support.

---

## Key Capabilities

- **Contract Intake & Parsing**: Upload `.docx`, `.pdf`, `.txt`, or `.md` agreements via drag-and-drop, automatically parse clauses, store files in Supabase Storage, and index semantic chunks into `pgvector`.
- **Automated Compliance Audit**: Evaluate contracts against mandatory legal & commercial criteria, extract executive intake metadata (parties, effective date, contract cap, governing law), and surface a high-risk exposure register.
- **Grounded Vector Q&A & Conflict Simulation**: Ask natural-language questions backed by semantic clause retrieval and section citations, or run *What-If* simulations to detect clause conflicts before proposing changes.
- **Redline Studio & Clause Drafting**: Generate AI-assisted redline proposals from plain-English instructions, review side-by-side diffs, and commit approved changes as new contract versions.
- **Git-Style Version History & Export**: Inspect commit logs across versions (`v1.0`, `v1.1`, ...), compare clause diffs, download `.docx` snapshots for any version, or roll back to a prior state.

---

## Application Walkthrough

### 1. Dashboard Overview
Summary metrics across the contract portfolio (total contracts, pending review, needs changes, completed), recent activity, and a **Needs Attention** queue for agreements requiring action.

![Dashboard Overview](screenshots/01_dashboard.png)

### 2. Contracts Repository
Searchable and filterable catalog of contracts with category chips (`All`, `SOW`, `MSA`, `SaaS`, `Privacy`, `SEC Filings`), audit status badges, and quick navigation.

![Contracts Repository](screenshots/02_contracts_repository.png)

### 3. Contract Upload & Ingestion
Modal workflow for uploading `.docx`, `.pdf`, `.txt`, or `.md` contracts with document title, counterparty, and contract type metadata.

![Upload New Contract Modal](screenshots/03_upload_modal.png)

### 4. Document Reader
Formatted contract reader featuring a section jump selector, in-document search, print view, and `.docx` export.

![Document Reader](screenshots/04_document_reader.png)

### 5. Compliance Audit & Risk Register
Automated scorecard showing passed/failed criteria, extracted executive intake summary, mandatory criteria evaluation, and high-risk exposure findings.

![Compliance Audit](screenshots/05_compliance_audit.png)

### 6. Grounded Vector Q&A & What-If Simulation
Persistent multi-session chat interface with section-cited answers and *What-If* conflict detection against existing contract terms.

![Vector Q&A Chat](screenshots/06_vector_qa_chat.png)

### 7. Redline Studio (Clause Amendment)
Draft clause modifications using plain-English instructions or suggested prompts, preview redlines, and commit new versions with author attribution.

![Redline Studio](screenshots/07_redline_studio.png)

### 8. Version Audit Trail & Rollback
Full commit history with active version indicator, expandable clause diffs, per-version `.docx` downloads, and one-click rollback.

![Version History](screenshots/08_version_history.png)

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite, Lucide Icons |
| **Backend** | FastAPI, Uvicorn, Pydantic |
| **Agent Orchestration** | LangGraph, LangChain, Google Gemini (`langchain-google-genai`) |
| **Database & Storage** | Supabase (PostgreSQL, `pgvector`, Supabase Storage) |
| **Document Processing & Embeddings** | `python-docx`, PyMuPDF (`pymupdf`), `fastembed` |

---

## Prerequisites

- **Python** 3.11+
- **Node.js** 18+ and `npm`
- **Google Gemini API Key** (for generative reasoning, auditing, Q&A, and redlining)
- **Supabase Project** with PostgreSQL (`pgvector` enabled) and a Storage bucket

---

## Setup & Configuration

### 1. Environment Variables
Copy `.env.example` to `.env` (in the project root and/or `backend/.env`) and fill in your credentials:

```env
GEMINI_API_KEY=your_gemini_api_key_here
DEFAULT_MODEL=gemini-2.5-flash
DEFAULT_TEMPERATURE=0.1
EMBEDDING_MODEL=models/text-embedding-004

SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key_here
SUPABASE_DB_URL=postgresql://postgres.your-project-ref:your_password@aws-0-region.pooler.supabase.com:6543/postgres
SUPABASE_STORAGE_BUCKET=contract-uploads

API_HOST=127.0.0.1
API_PORT=8000
ENVIRONMENT=development
```

### 2. Backend Setup

```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r backend/requirements.txt
```

*(Optional)* Seed sample contracts and index them into the vector store:

```bash
cd backend
python seed_data.py
python index_contracts.py
```

Start the FastAPI server:

```bash
cd backend
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

The Vite dev server runs at `http://localhost:5173` and proxies `/api` requests to `http://127.0.0.1:8000`.

---

## API Overview

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check |
| `GET` | `/api/contracts` | List all contracts |
| `GET` | `/api/contracts/{contract_id}` | Get contract details and content |
| `POST` | `/api/contracts/upload` | Upload and ingest a new contract |
| `POST` | `/api/contracts/reindex` | Re-index all contracts in the vector store |
| `POST` | `/api/contracts/{contract_id}/analyze` | Run compliance audit & risk analysis |
| `POST` | `/api/contracts/{contract_id}/qa` | Ask a grounded Q&A question |
| `POST` | `/api/contracts/{contract_id}/simulate-conflict` | Simulate a What-If clause conflict |
| `GET` | `/api/contracts/{contract_id}/chat/sessions` | List chat sessions for a contract |
| `POST` | `/api/contracts/{contract_id}/chat/sessions` | Create a new chat session |
| `GET` | `/api/contracts/{contract_id}/chat/sessions/{session_id}` | Get chat session messages |
| `POST` | `/api/contracts/{contract_id}/chat/sessions/{session_id}/message` | Send a message in a chat session |
| `DELETE` | `/api/contracts/{contract_id}/chat/sessions/{session_id}` | Delete a chat session |
| `POST` | `/api/contracts/{contract_id}/propose-amendment` | Generate an AI redline proposal |
| `POST` | `/api/contracts/{contract_id}/commit` | Commit an amendment as a new version |
| `GET` | `/api/contracts/{contract_id}/history` | Retrieve version commit history |
| `POST` | `/api/contracts/{contract_id}/rollback/{target_version_id}` | Roll back to a previous version |
| `GET` | `/api/contracts/{contract_id}/export` | Export contract as `.docx` |
