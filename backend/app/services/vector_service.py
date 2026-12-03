from typing import List, Dict, Any, Optional
from fastembed import TextEmbedding
from pgvector import Vector

from app.database import get_db
from app.services.parser_service import parse_contract_sections

EMBEDDING_MODEL_NAME = "BAAI/bge-small-en-v1.5"
EMBEDDING_DIMENSIONS = 384
_embeddings_client: Optional[TextEmbedding] = None


def get_embeddings_client() -> TextEmbedding:
    """Lazily initializes and returns the local ONNX FastEmbed model."""
    global _embeddings_client
    if _embeddings_client is None:
        _embeddings_client = TextEmbedding(model_name=EMBEDDING_MODEL_NAME)
    return _embeddings_client


def _embed_documents(texts: List[str]) -> List[List[float]]:
    """Computes 384-dimensional embeddings locally via ONNX for a list of text chunks."""
    if not texts:
        return []
    client = get_embeddings_client()
    return [vec.tolist() for vec in client.embed(texts)]


def _embed_query(query: str) -> List[float]:
    """Computes a 384-dimensional embedding locally via ONNX for a search query."""
    client = get_embeddings_client()
    return next(client.query_embed(query)).tolist()


def chunk_section_text(sec_title: str, sec_text: str, max_chunk_chars: int = 800) -> List[str]:
    """Splits a section into readable paragraph chunks while preserving section context."""
    paragraphs = [p.strip() for p in sec_text.split("\n\n") if p.strip()]
    if not paragraphs:
        return [f"{sec_title}: {sec_text}"] if sec_text.strip() else []

    chunks = []
    current_chunk = f"[{sec_title}]\n"

    for p in paragraphs:
        if len(current_chunk) + len(p) > max_chunk_chars:
            chunks.append(current_chunk.strip())
            current_chunk = f"[{sec_title}]\n{p}\n"
        else:
            current_chunk += f"{p}\n"

    if current_chunk.strip():
        chunks.append(current_chunk.strip())

    return chunks


def index_contract(contract_id: str, title: str, content: str) -> int:
    """Indexes an individual contract's sections and clauses into Supabase pgvector."""
    sections = parse_contract_sections(content)

    rows_to_insert = []
    chunk_counter = 0
    for sec_title, sec_body in sections.items():
        chunks = chunk_section_text(sec_title, sec_body)
        for chunk in chunks:
            rows_to_insert.append({
                "id": f"{contract_id}_chunk_{chunk_counter}",
                "contract_id": contract_id,
                "contract_title": title,
                "section_title": sec_title[:100],
                "chunk_index": chunk_counter,
                "content": chunk,
            })
            chunk_counter += 1

    embeddings = _embed_documents([r["content"] for r in rows_to_insert])

    with get_db() as conn:
        conn.execute("DELETE FROM contract_clause_embeddings WHERE contract_id = %s", (contract_id,))
        for row, emb in zip(rows_to_insert, embeddings):
            conn.execute(
                """
                INSERT INTO contract_clause_embeddings (
                    id, contract_id, contract_title, section_title, chunk_index, content, embedding
                ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    row["id"],
                    row["contract_id"],
                    row["contract_title"],
                    row["section_title"],
                    row["chunk_index"],
                    row["content"],
                    Vector(emb),
                ),
            )

    return len(rows_to_insert)


def query_contract_clauses(contract_id: str, query: str, top_k: int = 4) -> List[Dict[str, Any]]:
    """Performs semantic vector search filtered strictly to the given contract_id via pgvector."""
    q_vec = Vector(_embed_query(query))

    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT content, section_title, contract_id,
                   1 - (embedding <=> %s) AS relevance_score
            FROM contract_clause_embeddings
            WHERE contract_id = %s
            ORDER BY embedding <=> %s
            LIMIT %s
            """,
            (q_vec, contract_id, q_vec, top_k),
        ).fetchall()

    return [
        {
            "text": row["content"],
            "section_title": row["section_title"] or "General Provision",
            "contract_id": row["contract_id"],
            "relevance_score": round(max(0.0, float(row["relevance_score"] or 0.0)), 3),
        }
        for row in rows
    ]


def index_all_contracts_in_db(force: bool = False) -> Dict[str, int]:
    """Indexes all contracts currently stored in the PostgreSQL database."""
    stats: Dict[str, int] = {}
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT c.id, c.title, v.full_content
            FROM contracts c
            JOIN contract_versions v ON c.id = v.contract_id AND c.current_version = v.version_tag
            ORDER BY LENGTH(v.full_content) ASC
            """
        ).fetchall()
        existing_counts = {
            r["contract_id"]: r["cnt"]
            for r in conn.execute(
                "SELECT contract_id, COUNT(*) AS cnt FROM contract_clause_embeddings GROUP BY contract_id"
            ).fetchall()
        }

    for row in rows:
        c_id = row["id"]
        if not force and existing_counts.get(c_id, 0) > 0:
            stats[c_id] = existing_counts[c_id]
            continue
        count = index_contract(c_id, row["title"], row["full_content"])
        stats[c_id] = count

    return stats
