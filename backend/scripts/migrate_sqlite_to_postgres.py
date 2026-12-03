"""One-time migration script to copy data from local SQLite (contracts.db) to Supabase PostgreSQL."""

import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.database import get_db, init_db

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "contracts.db"

TABLES_IN_ORDER = [
    (
        "contracts",
        [
            "id", "title", "counterparty", "contract_type", "current_version",
            "status", "checklist_score", "checklist_json", "risk_flags_json",
            "metadata_json", "created_at", "updated_at",
        ],
        "id",
    ),
    (
        "contract_versions",
        [
            "version_id", "contract_id", "version_tag", "author_name",
            "commit_message", "full_content", "changelog_summary", "created_at",
        ],
        "version_id",
    ),
    (
        "version_diffs",
        [
            "id", "version_id", "section_number", "section_title",
            "before_text", "after_text", "rationale",
        ],
        "id",
    ),
    (
        "chat_sessions",
        ["session_id", "contract_id", "title", "created_at", "updated_at"],
        "session_id",
    ),
    (
        "chat_messages",
        [
            "id", "session_id", "sender", "text", "query_type",
            "citations_json", "conflict_report_json", "created_at",
        ],
        "id",
    ),
]


def migrate() -> None:
    if not DB_PATH.exists():
        print(f"No local SQLite DB found at {DB_PATH}. Nothing to migrate.")
        return

    init_db()
    sqlite_conn = sqlite3.connect(str(DB_PATH))
    sqlite_conn.row_factory = sqlite3.Row

    try:
        with get_db() as pg_conn:
            for table, cols, pk in TABLES_IN_ORDER:
                rows = sqlite_conn.execute(f"SELECT {', '.join(cols)} FROM {table}").fetchall()
                placeholders = ", ".join(["%s"] * len(cols))
                sql = (
                    f"INSERT INTO {table} ({', '.join(cols)}) "
                    f"VALUES ({placeholders}) ON CONFLICT ({pk}) DO NOTHING"
                )
                for row in rows:
                    pg_conn.execute(sql, tuple(row[col] for col in cols))

                pg_count = pg_conn.execute(f"SELECT COUNT(*) AS cnt FROM {table}").fetchone()["cnt"]
                print(f"{table}: SQLite={len(rows)} rows -> Postgres={pg_count} rows")
    finally:
        sqlite_conn.close()

    print("SQLite -> PostgreSQL migration complete.")


if __name__ == "__main__":
    migrate()
