import os
import sqlite3
from pathlib import Path

DB_PATH = os.getenv("DB_PATH", "data/operations.db")


def get_conn() -> sqlite3.Connection:
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA busy_timeout=15000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL,
                client_name TEXT NOT NULL,
                task_type TEXT NOT NULL DEFAULT 'classification',
                rate_per_task_inr REAL NOT NULL DEFAULT 4.5,
                min_golden_accuracy REAL NOT NULL DEFAULT 0.85,
                overlap_count INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS annotators (
                argilla_user_id TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                full_name TEXT NOT NULL,
                upi_id TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL REFERENCES projects(id),
                external_id TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                task_type TEXT NOT NULL DEFAULT 'classification',
                payload_json TEXT NOT NULL,
                redacted_text TEXT NOT NULL,
                is_golden INTEGER NOT NULL DEFAULT 0,
                golden_label TEXT,
                required_annotations INTEGER NOT NULL DEFAULT 1,
                consensus_label TEXT,
                consensus_status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL,
                UNIQUE(project_id, external_id),
                UNIQUE(project_id, content_hash)
            );

            CREATE TABLE IF NOT EXISTS annotations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id INTEGER NOT NULL REFERENCES tasks(id),
                project_id INTEGER NOT NULL REFERENCES projects(id),
                argilla_user_id TEXT NOT NULL,
                response_json TEXT NOT NULL,
                primary_label TEXT NOT NULL,
                qa_passed INTEGER NOT NULL DEFAULT 1,
                payout_inr REAL NOT NULL DEFAULT 0.0,
                payout_batch_id INTEGER REFERENCES payout_batches(id),
                submitted_at TEXT NOT NULL,
                UNIQUE(task_id, argilla_user_id)
            );

            CREATE TABLE IF NOT EXISTS payout_batches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL REFERENCES projects(id),
                argilla_user_id TEXT NOT NULL,
                task_count INTEGER NOT NULL,
                amount_inr REAL NOT NULL,
                gateway TEXT NOT NULL DEFAULT 'manual_upi',
                gateway_payout_id TEXT,
                payment_ref TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'settled',
                paid_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                actor TEXT NOT NULL,
                details_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )