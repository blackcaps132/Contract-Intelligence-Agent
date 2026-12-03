from contextlib import contextmanager
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pgvector.psycopg import register_vector
from app.config import SUPABASE_DB_URL

_pool: ConnectionPool | None = None


def _configure_connection(conn) -> None:
    """Register pgvector types on each pooled PostgreSQL connection."""
    register_vector(conn)


def get_pool() -> ConnectionPool:
    """Lazily initializes and returns the PostgreSQL connection pool."""
    global _pool
    if _pool is None:
        if not SUPABASE_DB_URL:
            raise RuntimeError("SUPABASE_DB_URL is not configured in environment variables.")
        _pool = ConnectionPool(
            conninfo=SUPABASE_DB_URL,
            min_size=1,
            max_size=10,
            kwargs={"row_factory": dict_row},
            configure=_configure_connection,
            check=ConnectionPool.check_connection,
        )
    return _pool


def get_connection():
    """Returns a PostgreSQL connection from the pool (prefer get_db() context manager)."""
    return get_pool().getconn()


@contextmanager
def get_db():
    """Context manager yielding a pooled PostgreSQL connection with commit/rollback."""
    pool = get_pool()
    with pool.connection() as conn:
        try:
            yield conn
            conn.commit()
        except Exception:
            if not conn.closed:
                conn.rollback()
            raise


def init_db():
    """Initializes the PostgreSQL schema with contracts, versions, diffs, and chat tables."""
    with get_db() as conn:
        conn.execute("CREATE EXTENSION IF NOT EXISTS vector;")

        # 1. Contracts master table
        conn.execute("""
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
        """)

        # 2. Contract versions table (Git-style Commits)
        conn.execute("""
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
        """)

        # 3. Clause diffs table (detailed changes per commit)
        conn.execute("""
        CREATE TABLE IF NOT EXISTS version_diffs (
            id TEXT PRIMARY KEY,
            version_id TEXT NOT NULL REFERENCES contract_versions (version_id) ON DELETE CASCADE,
            section_number TEXT NOT NULL,
            section_title TEXT NOT NULL,
            before_text TEXT NOT NULL,
            after_text TEXT NOT NULL,
            rationale TEXT NOT NULL
        );
        """)

        # 4. Chat sessions table (multi-thread conversation history)
        conn.execute("""
        CREATE TABLE IF NOT EXISTS chat_sessions (
            session_id TEXT PRIMARY KEY,
            contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        """)

        # 5. Chat messages table
        conn.execute("""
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
        """)

        conn.execute("CREATE INDEX IF NOT EXISTS idx_contract_versions_contract_id ON contract_versions (contract_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_version_diffs_version_id ON version_diffs (version_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_chat_sessions_contract_id ON chat_sessions (contract_id);")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_chat_messages_session_id ON chat_messages (session_id);")

        # 6. Clause vector embeddings table (pgvector)
        conn.execute("""
        CREATE TABLE IF NOT EXISTS contract_clause_embeddings (
            id TEXT PRIMARY KEY,
            contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
            contract_title TEXT NOT NULL,
            section_title TEXT NOT NULL,
            chunk_index INTEGER NOT NULL,
            content TEXT NOT NULL,
            embedding vector(384) NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW()
        );
        """)
        conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_clause_embeddings_hnsw
            ON contract_clause_embeddings
            USING hnsw (embedding vector_cosine_ops);
        """)
        conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_clause_embeddings_contract_id
            ON contract_clause_embeddings (contract_id);
        """)


if __name__ == "__main__":
    init_db()
    print("PostgreSQL database initialized successfully.")
