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
                    payout_status TEXT NOT NULL DEFAULT 'unpaid',
                    payout_batch_id INTEGER,
                    submitted_at TEXT NOT NULL,
                    PRIMARY KEY (project_id, task_id)
                );

                CREATE TABLE IF NOT EXISTS annotators (
                    argilla_user_id TEXT PRIMARY KEY,
                    username TEXT NOT NULL UNIQUE,
                    full_name TEXT NOT NULL,
                    upi_id TEXT NOT NULL,
                    active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    nda_signed INTEGER NOT NULL DEFAULT 0,
                    verified_at TEXT
                );

                CREATE TABLE IF NOT EXISTS payout_batches (
                    batch_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id INTEGER NOT NULL,
                    argilla_user_id TEXT NOT NULL,
                    task_count INTEGER NOT NULL,
                    amount_inr REAL NOT NULL,
                    payment_ref TEXT NOT NULL,
                    paid_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS ingestion_batches (
                    batch_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id INTEGER NOT NULL,
                    dataset_name TEXT NOT NULL,
                    workspace TEXT NOT NULL,
                    task_count INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_tasks_annotator
                ON completed_tasks (project_id, annotator_email);
                """
            )

            annotator_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(annotators);").fetchall()
            }
            if annotator_cols and "argilla_user_id" not in annotator_cols:
                conn.execute("DROP TABLE annotators;")
                conn.execute(
                    """
                    CREATE TABLE annotators (
                        argilla_user_id TEXT PRIMARY KEY,
                        username TEXT NOT NULL UNIQUE,
                        full_name TEXT NOT NULL,
                        upi_id TEXT NOT NULL,
                        active INTEGER NOT NULL DEFAULT 1,
                        created_at TEXT NOT NULL,
                        nda_signed INTEGER NOT NULL DEFAULT 0,
                        verified_at TEXT
                    );
                    """
                )

            annotator_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(annotators);").fetchall()
            }
            if "nda_signed" not in annotator_cols:
                conn.execute(
                    "ALTER TABLE annotators ADD COLUMN nda_signed INTEGER NOT NULL DEFAULT 0;"
                )
            if "verified_at" not in annotator_cols:
                conn.execute("ALTER TABLE annotators ADD COLUMN verified_at TEXT;")

            existing_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(completed_tasks);").fetchall()
            }
            if "payout_status" not in existing_cols:
                conn.execute(
                    "ALTER TABLE completed_tasks ADD COLUMN payout_status TEXT NOT NULL DEFAULT 'unpaid';"
                )
            if "payout_batch_id" not in existing_cols:
                conn.execute(
                    "ALTER TABLE completed_tasks ADD COLUMN payout_batch_id INTEGER;"
                )

            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_tasks_payout_status
                ON completed_tasks (project_id, annotator_email, payout_status);
                """
            )

    def upsert_annotator(
        self,
        *,
        argilla_user_id: str,
        username: str,
        full_name: str,
        upi_id: str,
        active: bool = True,
    ) -> dict[str, Any]:
        created_at = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO annotators (
                    argilla_user_id, username, full_name, upi_id, active, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(argilla_user_id) DO UPDATE SET
                    username = excluded.username,
                    full_name = excluded.full_name,
                    upi_id = excluded.upi_id,
                    active = excluded.active
                """,
                (argilla_user_id, username, full_name, upi_id, int(active), created_at),
            )
        return {
            "argilla_user_id": argilla_user_id,
            "username": username,
            "full_name": full_name,
            "upi_id": upi_id,
            "active": active,
        }

    def list_annotators(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT argilla_user_id, username, full_name, upi_id, active, created_at
                FROM annotators
                ORDER BY created_at DESC
                """
            ).fetchall()
            return [dict(row) for row in rows]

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
                    payout_inr, payout_status, submitted_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?)
                ON CONFLICT(project_id, task_id) DO UPDATE SET
                    annotator_email = excluded.annotator_email,
                    clean_text = excluded.clean_text,
                    human_label = excluded.human_label,
                    is_golden = excluded.is_golden,
                    expected_label = excluded.expected_label,
                    qa_passed = excluded.qa_passed,
                    payout_inr = excluded.payout_inr,
                    payout_status = CASE
                        WHEN completed_tasks.payout_status = 'paid'
                             AND completed_tasks.payout_inr = excluded.payout_inr
                        THEN 'paid'
                        ELSE 'unpaid'
                    END,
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
                t.project_id,
                t.annotator_email,
                u.username,
                u.full_name,
                u.upi_id,
                COUNT(*) AS total_submitted,
                SUM(t.qa_passed) AS approved_tasks,
                SUM(t.is_golden) AS golden_tasks_seen,
                ROUND(
                    100.0 * SUM(CASE WHEN t.is_golden = 1 AND t.qa_passed = 1 THEN 1 ELSE 0 END)
                    / NULLIF(SUM(t.is_golden), 0),
                    1
                ) AS golden_accuracy_pct,
                ROUND(SUM(t.payout_inr), 2) AS total_payout_inr,
                ROUND(
                    SUM(CASE WHEN t.payout_status = 'unpaid' THEN t.payout_inr ELSE 0.0 END),
                    2
                ) AS unpaid_payout_inr,
                ROUND(
                    SUM(CASE WHEN t.payout_status = 'paid' THEN t.payout_inr ELSE 0.0 END),
                    2
                ) AS paid_payout_inr
            FROM completed_tasks t
            LEFT JOIN annotators u
                ON t.annotator_email = u.argilla_user_id
        """
        params: list[Any] = []
        if project_id is not None:
            query += " WHERE t.project_id = ?"
            params.append(project_id)

        query += """
            GROUP BY
                t.project_id, t.annotator_email,
                u.username, u.full_name, u.upi_id
            ORDER BY total_payout_inr DESC
        """

        with self._connect() as conn:
            rows = conn.execute(query, params).fetchall()
            return [dict(row) for row in rows]

    def get_unpaid_payouts(self, project_id: int | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT
                t.project_id,
                t.annotator_email AS argilla_user_id,
                COALESCE(u.username, 'unregistered') AS username,
                COALESCE(u.full_name, 'Unregistered Annotator') AS full_name,
                COALESCE(u.upi_id, 'MISSING_UPI') AS upi_id,
                COUNT(*) AS payable_tasks,
                ROUND(SUM(t.payout_inr), 2) AS unpaid_amount_inr
            FROM completed_tasks t
            LEFT JOIN annotators u
                ON t.annotator_email = u.argilla_user_id
            WHERE t.payout_status = 'unpaid' AND t.payout_inr > 0
        """
        params: list[Any] = []
        if project_id is not None:
            query += " AND t.project_id = ?"
            params.append(project_id)

        query += """
            GROUP BY
                t.project_id, t.annotator_email,
                u.username, u.full_name, u.upi_id
            ORDER BY unpaid_amount_inr DESC
        """

        with self._connect() as conn:
            rows = conn.execute(query, params).fetchall()
            return [dict(row) for row in rows]

    def settle_payout(
        self,
        *,
        project_id: int,
        argilla_user_id: str,
        payment_ref: str,
        min_golden_accuracy_pct: float = 85.0,
    ) -> dict[str, Any]:
        paid_at = datetime.now(timezone.utc).isoformat()
        conn = self._connect()
        conn.isolation_level = None
        try:
            conn.execute("BEGIN IMMEDIATE")
            summary = conn.execute(
                """
                SELECT
                    COALESCE(SUM(CASE
                        WHEN payout_status = 'unpaid' AND payout_inr > 0 THEN 1
                        ELSE 0
                    END), 0) AS task_count,
                    COALESCE(ROUND(SUM(CASE
                        WHEN payout_status = 'unpaid' AND payout_inr > 0 THEN payout_inr
                        ELSE 0.0
                    END), 2), 0.0) AS amount_inr,
                    COALESCE(SUM(is_golden), 0) AS golden_task_count,
                    COALESCE(SUM(CASE
                        WHEN is_golden = 1 AND qa_passed = 1 THEN 1
                        ELSE 0
                    END), 0) AS golden_passed_count
                FROM completed_tasks
                WHERE project_id = ?
                  AND annotator_email = ?
                """,
                (project_id, argilla_user_id),
            ).fetchone()

            task_count = int(summary["task_count"])
            amount_inr = float(summary["amount_inr"])
            if task_count == 0 or amount_inr <= 0:
                conn.execute("COMMIT")
                return {
                    "status": "nothing_to_settle",
                    "project_id": project_id,
                    "argilla_user_id": argilla_user_id,
                }

            golden_task_count = int(summary["golden_task_count"])
            golden_accuracy_pct = (
                100.0 * int(summary["golden_passed_count"]) / golden_task_count
                if golden_task_count
                else None
            )
            if (
                golden_accuracy_pct is not None
                and golden_accuracy_pct < min_golden_accuracy_pct
            ):
                conn.execute("COMMIT")
                return {
                    "status": "qa_threshold_not_met",
                    "project_id": project_id,
                    "argilla_user_id": argilla_user_id,
                    "golden_accuracy_pct": round(golden_accuracy_pct, 1),
                    "min_golden_accuracy_pct": min_golden_accuracy_pct,
                }

            cur = conn.execute(
                """
                INSERT INTO payout_batches (
                    project_id, argilla_user_id, task_count, amount_inr, payment_ref, paid_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (project_id, argilla_user_id, task_count, amount_inr, payment_ref, paid_at),
            )
            batch_id = int(cur.lastrowid)

            conn.execute(
                """
                UPDATE completed_tasks
                SET payout_status = 'paid',
                    payout_batch_id = ?
                WHERE project_id = ?
                  AND annotator_email = ?
                  AND payout_status = 'unpaid'
                  AND payout_inr > 0
                """,
                (batch_id, project_id, argilla_user_id),
            )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

        return {
            "status": "settled",
            "batch_id": batch_id,
            "project_id": project_id,
            "argilla_user_id": argilla_user_id,
            "task_count": task_count,
            "amount_inr": amount_inr,
            "payment_ref": payment_ref,
            "paid_at": paid_at,
        }

    def record_ingestion_batch(
        self,
        *,
        project_id: int,
        dataset_name: str,
        workspace: str,
        task_count: int,
    ) -> int:
        created_at = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO ingestion_batches (
                    project_id, dataset_name, workspace, task_count, created_at
                )
                VALUES (?, ?, ?, ?, ?)
                """,
                (project_id, dataset_name, workspace, task_count, created_at),
            )
            return int(cur.lastrowid)

    def list_payout_batches(self, project_id: int | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT
                b.batch_id,
                b.project_id,
                b.argilla_user_id,
                u.username,
                u.full_name,
                u.upi_id,
                b.task_count,
                b.amount_inr,
                b.payment_ref,
                b.paid_at
            FROM payout_batches b
            LEFT JOIN annotators u
                ON b.argilla_user_id = u.argilla_user_id
        """
        params: list[Any] = []
        if project_id is not None:
            query += " WHERE b.project_id = ?"
            params.append(project_id)

        query += " ORDER BY b.batch_id DESC"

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