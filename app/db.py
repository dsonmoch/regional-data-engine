from __future__ import annotations

from contextlib import contextmanager
import os
from pathlib import Path
import sqlite3
from typing import Iterator

DEFAULT_DB_PATH = os.getenv("DB_PATH", "data/operations.db")


def resolve_db_path(db_path: str | None = None) -> Path:
    path = Path(db_path or os.getenv("DB_PATH") or DEFAULT_DB_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


DB_PATH: Path = resolve_db_path()


@contextmanager
def get_conn(db_path: str | None = None) -> Iterator[sqlite3.Connection]:
    resolved = resolve_db_path(db_path)
    conn = sqlite3.connect(str(resolved), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA busy_timeout=10000;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: str | None = None) -> None:
    with get_conn(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'annotator')),
                password_hash TEXT NOT NULL,
                must_change_password INTEGER NOT NULL DEFAULT 1,
                permissions_json TEXT NOT NULL DEFAULT '{}',
                phone TEXT NOT NULL DEFAULT '',
                upi_id TEXT NOT NULL DEFAULT '',
                bank_account_last4 TEXT NOT NULL DEFAULT '',
                ifsc_code TEXT NOT NULL DEFAULT '',
                nda_signed INTEGER NOT NULL DEFAULT 0,
                kyc_verified INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                client_name TEXT NOT NULL,
                task_type TEXT NOT NULL DEFAULT 'classification',
                guidelines_md TEXT NOT NULL DEFAULT '',
                labels_json TEXT NOT NULL DEFAULT '[]',
                rate_per_task_inr REAL NOT NULL DEFAULT 4.5,
                min_golden_accuracy_pct REAL NOT NULL DEFAULT 85.0,
                overlap_count INTEGER NOT NULL DEFAULT 2,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS project_assignments (
                project_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                assigned_at TEXT NOT NULL,
                PRIMARY KEY (project_id, user_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                external_ref TEXT NOT NULL DEFAULT '',
                payload_json TEXT NOT NULL,
                is_golden INTEGER NOT NULL DEFAULT 0,
                expected_label TEXT,
                required_overlap INTEGER NOT NULL DEFAULT 2,
                status TEXT NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'consensus', 'disputed', 'adjudicated')),
                final_label TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS task_leases (
                task_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                leased_until TEXT NOT NULL,
                PRIMARY KEY (task_id, user_id),
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS annotations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                task_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                human_label TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                time_spent_sec INTEGER NOT NULL DEFAULT 0,
                is_golden INTEGER NOT NULL DEFAULT 0,
                golden_passed INTEGER,
                rate_inr REAL NOT NULL DEFAULT 0.0,
                payout_status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (payout_status IN ('pending', 'approved', 'paid', 'rejected')),
                payout_batch_id INTEGER,
                submitted_at TEXT NOT NULL,
                UNIQUE (task_id, user_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS payout_batches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                task_count INTEGER NOT NULL,
                gross_inr REAL NOT NULL,
                tds_inr REAL NOT NULL DEFAULT 0.0,
                net_inr REAL NOT NULL,
                upi_id_snapshot TEXT NOT NULL,
                payment_ref TEXT NOT NULL,
                settled_by TEXT NOT NULL,
                settled_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id),
                FOREIGN KEY (user_id) REFERENCES users(id)
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                actor TEXT NOT NULL,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            );

<<<<<<< HEAD
=======
            CREATE TABLE IF NOT EXISTS data_sources (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                provider TEXT NOT NULL
                    CHECK (provider IN ('s3', 'google_drive', 'local_folder', 'url')),
                source_uri TEXT NOT NULL,
                file_format TEXT NOT NULL DEFAULT 'auto',
                auto_sync_enabled INTEGER NOT NULL DEFAULT 1,
                poll_interval_minutes INTEGER NOT NULL DEFAULT 15,
                last_checked_at TEXT,
                last_sync_status TEXT NOT NULL DEFAULT 'idle',
                last_sync_message TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS ingested_source_files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_id INTEGER NOT NULL,
                object_key TEXT NOT NULL,
                version_tag TEXT NOT NULL DEFAULT '',
                rows_imported INTEGER NOT NULL DEFAULT 0,
                rows_skipped INTEGER NOT NULL DEFAULT 0,
                ingested_at TEXT NOT NULL,
                UNIQUE (source_id, object_key, version_tag),
                FOREIGN KEY (source_id) REFERENCES data_sources(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_data_sources_project ON data_sources(project_id);
            CREATE INDEX IF NOT EXISTS idx_ingested_files_source ON ingested_source_files(source_id);
>>>>>>> Integrating-Annotator-Dashboard
            CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status);
            CREATE INDEX IF NOT EXISTS idx_annotations_project_user ON annotations(project_id, user_id);
            CREATE INDEX IF NOT EXISTS idx_annotations_payout_status ON annotations(payout_status);
            CREATE INDEX IF NOT EXISTS idx_leases_until ON task_leases(leased_until);
            """
        )

        cols = {r["name"] for r in conn.execute("PRAGMA table_info(data_sources)").fetchall()}
        if "file_format" not in cols:
            conn.execute(
                "ALTER TABLE data_sources ADD COLUMN file_format TEXT NOT NULL DEFAULT 'auto'"
            )