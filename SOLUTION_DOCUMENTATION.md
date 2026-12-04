# Contract Intelligence & Versioning Agent — Solution Documentation

## 1. Executive Overview
The **Contract Intelligence & Versioning Agent** is an AI-powered contract lifecycle copilot for legal and procurement teams. It automates contract intake, compliance auditing, vector-grounded Q&A, *What-If* conflict simulation, plain-English redline drafting, and Git-style version control with `.docx` export and rollback.

| Capability | Description |
| :--- | :--- |
| **Intake & Parsing** | Drag-and-drop upload for `.docx`, `.pdf`, `.txt`, and `.md`; clause segmentation, object storage, and vector indexing. |
| **Compliance Audit** | Evaluates mandatory legal/commercial criteria, extracts executive metadata (parties, dates, cap, governing law), and builds a risk register. |
| **Grounded Q&A & What-If** | Multi-session chat with section-cited answers and cross-clause conflict simulation before edits are drafted. |
| **Redline Studio** | Generates AI-assisted clause amendments from plain-English instructions with word-level diffs and human approval. |
| **Version History & Rollback** | Git-style commit log (`v1.0`, `v1.1`, …), expandable clause diffs, per-version `.docx` export, and one-click rollback. |

---

## 2. Microsoft Azure Target Architecture

The diagram below illustrates the enterprise Microsoft-stack architecture for deploying the solution on Azure using **Microsoft Agent Framework**, **Azure AI Search**, and **Azure Web App**.

```mermaid
flowchart TB
    User([Legal / Procurement User]) --> Entra[Microsoft Entra ID<br/>SSO & RBAC]
    Entra --> SWA[Azure Web App / Static Web Apps<br/>React 18 + Vite SPA]

    SWA -->|HTTPS / REST API| AppSvc[Azure Web App - Linux Container<br/>FastAPI Backend & API Gateway]

    subgraph AgentLayer["Orchestration & AI Layer"]
        MAF[Microsoft Agent Framework<br/>Semantic Kernel / Foundry Agents]
        AuditAgent[Compliance Audit<br/>Agent]
        QAAgent[Grounded Q&A &<br/>Conflict Agent]
        AmendAgent[Redline & Versioning<br/>Agent - HITL]
        MAF --> AuditAgent
        MAF --> QAAgent
        MAF --> AmendAgent
    end

    AppSvc --> MAF
    AuditAgent & QAAgent & AmendAgent --> AOAI[Azure OpenAI Service<br/>GPT-4o & text-embedding-3]

    subgraph DataLayer["Search, Storage & Persistence"]
        AISearch[Azure AI Search<br/>Hybrid Vector + Semantic Index]
        AzPG[(Azure Database for PostgreSQL<br/>Contracts, Versions, Diffs, Chats)]
        Blob[(Azure Blob Storage<br/>Raw Uploads & .docx Snapshots)]
        DocIntel[Azure AI Document Intelligence<br/>PDF / DOCX Layout Extraction]
    end

    AppSvc --> DocIntel
    DocIntel --> AISearch
    QAAgent -->|Hybrid Retrieval| AISearch
    AppSvc --> AzPG
    AppSvc --> Blob

    subgraph OpsLayer["Security & Observability"]
        KV[Azure Key Vault<br/>Secrets & Connection Strings]
        Monitor[Azure Monitor & App Insights<br/>Telemetry & Audit Logs]
    end

    AppSvc -.-> KV
    AppSvc -.-> Monitor
    MAF -.-> Monitor
```

### Microsoft Technology Mapping

| Layer | Current Local/MVP Stack | Microsoft Azure Target Stack | Role in Solution |
| :--- | :--- | :--- | :--- |
| **Frontend Hosting** | React 18 + Vite | **Azure Web App** / Azure Static Web Apps | Serves Dashboard, Repository, Reader, Audit, Chat, Redline, and History views. |
| **Identity & Access** | Local / Unauthenticated | **Microsoft Entra ID** | Enterprise SSO, role-based access, and author attribution on commits. |
| **Backend API** | FastAPI + Uvicorn | **Azure Web App (Containers)** | Hosts REST endpoints (`/api/contracts/*`), upload pipeline, and `.docx` export. |
| **Agent Orchestration** | LangGraph (`StateGraph`) | **Microsoft Agent Framework** | Coordinates Compliance Audit, Q&A/Conflict, and Redline (human-in-the-loop) agents. |
| **LLM & Embeddings** | Google Gemini + `fastembed` | **Azure OpenAI Service** | Powers legal reasoning, clause drafting, and vector embeddings. |
| **Vector & Hybrid Search** | `pgvector` (HNSW, 384-dim) | **Azure AI Search** | Hybrid vector + keyword + semantic ranking over segmented contract clauses. |
| **Document Parsing** | `python-docx` + PyMuPDF | **Azure AI Document Intelligence** + `python-docx` | Extracts structured sections from PDFs/DOCX; generates versioned `.docx` exports. |
| **Relational Database** | Supabase PostgreSQL | **Azure Database for PostgreSQL** | Stores contracts, version commits, clause diffs, and multi-session chat history. |
| **Object Storage** | Supabase Storage | **Azure Blob Storage** | Persists original uploaded agreements and immutable version snapshots. |
| **Security & Monitoring** | `.env` configuration | **Azure Key Vault** + **Azure Monitor** | Manages secrets/keys and captures agent traces, latency, and audit telemetry. |

---

## 3. Core Agent Workflows & Data Model

### Agent Workflows
1. **Compliance & Risk Audit (`analysis_graph` / Audit Agent)**: Parses contract sections, evaluates mandatory legal and commercial criteria (e.g., NTE budget cap, rate card/payment terms, deliverables, IP ownership, termination notice, governing law), extracts executive metadata, and generates remediation boilerplates mapped to existing or new (`N+1`) sections.
2. **Grounded Q&A & Conflict Simulation (`qa_conflict_graph` / Q&A Agent)**: Classifies incoming prompts into `QUESTION` or `PROPOSED_CHANGE`, retrieves top-$k$ relevant clauses from the vector index, and either returns a section-cited answer or runs a cross-clause *What-If* conflict report.
3. **Redline & Versioning (`amendment_graph` / Amendment Agent)**: Drafts replacement clause text and word-level diffs from plain-English instructions; pauses for human approval before committing a new version (`v1.x`), recording diffs, and re-indexing updated clauses.

### Relational & Vector Schema
| Table | Purpose |
| :--- | :--- |
| `contracts` | Master record: title, counterparty, type, `current_version`, status, `checklist_score`, audit JSON, and metadata. |
| `contract_versions` | Git-style commit snapshots (`version_tag`, `author_name`, `commit_message`, `full_content`, `changelog_summary`). |
| `version_diffs` | Per-commit clause changes (`section_number`, `section_title`, `before_text`, `after_text`, `rationale`). |
| `chat_sessions` / `chat_messages` | Persistent multi-thread Q&A and conflict simulation history per contract. |
| `contract_clause_embeddings` | Chunked clause text and vector embeddings (migrated to **Azure AI Search** in the Azure target). |

---

## 4. API Surface & Deployment Summary

### Key REST Endpoints
- **Contracts & Ingestion**: `GET /api/contracts`, `GET /api/contracts/{id}`, `POST /api/contracts/upload`, `POST /api/contracts/reindex`, `GET /api/contracts/{id}/export`
- **Audit & Intelligence**: `POST /api/contracts/{id}/analyze`, `POST /api/contracts/{id}/qa`, `POST /api/contracts/{id}/simulate-conflict`
- **Chat Sessions**: `GET/POST /api/contracts/{id}/chat/sessions`, `GET/POST/DELETE .../sessions/{session_id}`
- **Versioning**: `POST /api/contracts/{id}/propose-amendment`, `POST /api/contracts/{id}/commit`, `GET /api/contracts/{id}/history`, `POST /api/contracts/{id}/rollback/{version_id}`

### Local Development Quickstart
1. **Backend**: Create `.venv`, run `pip install -r backend/requirements.txt`, configure `.env` (LLM key + Postgres/Storage credentials), then start `uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`.
2. **Frontend**: Run `cd frontend && npm install && npm run dev` (Vite serves on `http://localhost:5173` and proxies `/api` to port `8000`).
3. **Azure Deployment**: Package the FastAPI backend and React SPA as containers or separate Azure Web Apps, connect Managed Identity to **Azure Key Vault**, **Azure OpenAI**, **Azure AI Search**, **Azure Database for PostgreSQL**, and **Azure Blob Storage**, and enable **Microsoft Entra ID** authentication.
