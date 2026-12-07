import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


class AnnotationRepository:
    def __init__(self, db_path: str = "data/operations.db") -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS completed_tasks (
                    project_id INTEGER NOT NULL,
                    task_id INTEGER NOT NULL,
                    annotator_email TEXT NOT NULL,
                    clean_text TEXT NOT NULL,
                    human_label TEXT NOT NULL,
                    is_golden INTEGER NOT NULL DEFAULT 0,
                    expected_label TEXT,
                    qa_passed INTEGER NOT NULL DEFAULT 1,
                    payout_inr REAL NOT NULL DEFAULT 0.0,
                    submitted_at TEXT NOT NULL,
                    PRIMARY KEY (project_id, task_id)
                );

                CREATE INDEX IF NOT EXISTS idx_tasks_annotator
                ON completed_tasks (project_id, annotator_email);
                """
            )

    def upsert_annotation(
        self,
        *,
        project_id: int,
        task_id: int,
        annotator_email: str,
        clean_text: str,
        human_label: str,
        is_golden: bool,
        expected_label: str | None,
        rate_inr: float,
    ) -> dict[str, Any]:
        # Golden-set tasks must match expected_label; regular tasks auto-pass Phase 1 QA
        qa_passed = (not is_golden) or (human_label == expected_label)
        payout_inr = round(rate_inr, 2) if qa_passed else 0.0
        submitted_at = datetime.now(timezone.utc).isoformat()

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO completed_tasks (
                    project_id, task_id, annotator_email, clean_text,
                    human_label, is_golden, expected_label, qa_passed,
                    payout_inr, submitted_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(project_id, task_id) DO UPDATE SET
                    annotator_email = excluded.annotator_email,
                    clean_text = excluded.clean_text,
                    human_label = excluded.human_label,
                    is_golden = excluded.is_golden,
                    expected_label = excluded.expected_label,
                    qa_passed = excluded.qa_passed,
                    payout_inr = excluded.payout_inr,
                    submitted_at = excluded.submitted_at
                """,
                (
                    project_id,
                    task_id,
                    annotator_email,
                    clean_text,
                    human_label,
                    int(is_golden),
                    expected_label,
                    int(qa_passed),
                    payout_inr,
                    submitted_at,
                ),
            )

        return {
            "project_id": project_id,
            "task_id": task_id,
            "annotator_email": annotator_email,
            "human_label": human_label,
            "is_golden": is_golden,
            "qa_passed": qa_passed,
            "payout_inr": payout_inr,
        }

    def get_annotator_stats(self, project_id: int | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT
                project_id,
                annotator_email,
                COUNT(*) AS total_submitted,
                SUM(qa_passed) AS approved_tasks,
                SUM(is_golden) AS golden_tasks_seen,
                ROUND(
                    100.0 * SUM(CASE WHEN is_golden = 1 AND qa_passed = 1 THEN 1 ELSE 0 END)
                    / NULLIF(SUM(is_golden), 0),
                    1
                ) AS golden_accuracy_pct,
                ROUND(SUM(payout_inr), 2) AS total_payout_inr
            FROM completed_tasks
        """
        params: tuple[Any, ...] = ()
        if project_id is not None:
            query += " WHERE project_id = ?"
            params = (project_id,)

        query += " GROUP BY project_id, annotator_email ORDER BY total_payout_inr DESC"

        with self._connect() as conn:
            rows = conn.execute(query, params).fetchall()
            return [dict(row) for row in rows]

    def fetch_deliverable_records(self, project_id: int) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    task_id,
                    clean_text AS text,
                    human_label AS label,
                    submitted_at
                FROM completed_tasks
                WHERE project_id = ? AND qa_passed = 1 AND is_golden = 0
                ORDER BY task_id ASC
                """,
                (project_id,),
            ).fetchall()
            return [dict(row) for row in rows]