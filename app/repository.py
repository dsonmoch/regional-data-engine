import json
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
        conn = sqlite3.connect(self.db_path, timeout=15.0)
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

                CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    details_json TEXT NOT NULL,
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

    def _annotation_columns(self, conn: sqlite3.Connection) -> tuple[set[str], str, str]:
        cols = {
            r["name"]
            for r in conn.execute("PRAGMA table_info(annotations)").fetchall()
        }
        user_col = "argilla_user_id" if "argilla_user_id" in cols else "annotator_email"
        label_col = "primary_label" if "primary_label" in cols else "human_label"
        return cols, user_col, label_col

    def log_audit(
        self,
        *,
        event_type: str,
        actor: str = "admin",
        details: dict[str, Any] | None = None,
    ) -> None:
        created_at = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO audit_logs (event_type, actor, details_json, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    event_type,
                    actor,
                    json.dumps(details or {}, ensure_ascii=False),
                    created_at,
                ),
            )

    def list_audit_logs(self, limit: int = 25) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 200))
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, event_type, actor, details_json, created_at
                FROM audit_logs
                ORDER BY id DESC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()
            result: list[dict[str, Any]] = []
            for row in rows:
                item = dict(row)
                try:
                    item["details"] = json.loads(item.pop("details_json"))
                except Exception:
                    item["details"] = {}
                result.append(item)
            return result

    def upsert_annotator(
        self,
        *,
        argilla_user_id: str,
        username: str,
        full_name: str,
        upi_id: str,
        active: bool = True,
        nda_signed: bool = False,
        kyc_verified: bool = False,
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        nda_int = 1 if nda_signed else 0
        with self._connect() as conn:
            existing = conn.execute(
                "SELECT verified_at FROM annotators WHERE argilla_user_id = ?",
                (argilla_user_id,),
            ).fetchone()
            if kyc_verified:
                verified_at = existing["verified_at"] if existing and existing["verified_at"] else now
            else:
                verified_at = None

            conn.execute(
                """
                INSERT INTO annotators (
                    argilla_user_id, username, full_name, upi_id,
                    active, created_at, nda_signed, verified_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(argilla_user_id) DO UPDATE SET
                    username = excluded.username,
                    full_name = excluded.full_name,
                    upi_id = excluded.upi_id,
                    active = excluded.active,
                    nda_signed = excluded.nda_signed,
                    verified_at = excluded.verified_at
                """,
                (
                    argilla_user_id,
                    username,
                    full_name,
                    upi_id,
                    int(active),
                    now,
                    nda_int,
                    verified_at,
                ),
            )
        return {
            "argilla_user_id": argilla_user_id,
            "username": username,
            "full_name": full_name,
            "upi_id": upi_id,
            "active": active,
            "nda_signed": bool(nda_signed),
            "kyc_verified": bool(verified_at),
            "verified_at": verified_at,
        }

    def list_annotators(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    argilla_user_id, username, full_name, upi_id,
                    active, nda_signed, verified_at, created_at
                FROM annotators
                ORDER BY created_at DESC
                """
            ).fetchall()
            out: list[dict[str, Any]] = []
            for row in rows:
                d = dict(row)
                d["kyc_verified"] = bool(d.get("verified_at"))
                out.append(d)
            return out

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

            has_annotations_table = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='annotations'"
            ).fetchone()
            if has_annotations_table:
                ann_cols, user_col, label_col = self._annotation_columns(conn)
                has_task_fk = False
                if "task_id" in ann_cols:
                    fk_rows = conn.execute("PRAGMA foreign_key_list(annotations)").fetchall()
                    has_task_fk = any(
                        fk["from"] == "task_id" and fk["table"] == "tasks"
                        for fk in fk_rows
                    )

                task_exists = True
                if has_task_fk:
                    task_exists = (
                        conn.execute("SELECT 1 FROM tasks WHERE id = ?", (task_id,)).fetchone()
                        is not None
                    )

                if task_exists and {"task_id", "project_id", user_col, label_col}.issubset(ann_cols):
                    conn.execute(
                        f"CREATE UNIQUE INDEX IF NOT EXISTS idx_annotations_task_user ON annotations(task_id, {user_col})"
                    )

                    insert_cols = [
                        "task_id",
                        "project_id",
                        user_col,
                        label_col,
                        "qa_passed",
                        "payout_inr",
                        "submitted_at",
                    ]
                    insert_vals: list[Any] = [
                        task_id,
                        project_id,
                        annotator_email,
                        human_label,
                        int(qa_passed),
                        payout_inr,
                        submitted_at,
                    ]
                    update_assignments = [
                        f"{label_col} = excluded.{label_col}",
                        "qa_passed = excluded.qa_passed",
                        "payout_inr = excluded.payout_inr",
                        "submitted_at = excluded.submitted_at",
                    ]

                    if "clean_text" in ann_cols:
                        insert_cols.append("clean_text")
                        insert_vals.append(clean_text or "")
                        update_assignments.append("clean_text = excluded.clean_text")

                    if "response_json" in ann_cols:
                        insert_cols.append("response_json")
                        insert_vals.append(
                            json.dumps(
                                {"label": human_label, "text": clean_text or ""},
                                ensure_ascii=False,
                            )
                        )
                        update_assignments.append("response_json = excluded.response_json")

                    placeholders = ", ".join("?" for _ in insert_cols)
                    col_sql = ", ".join(insert_cols)
                    update_sql = ", ".join(update_assignments)

                    conn.execute(
                        f"""
                        INSERT INTO annotations ({col_sql})
                        VALUES ({placeholders})
                        ON CONFLICT(task_id, {user_col}) DO UPDATE SET
                            {update_sql}
                        """,
                        insert_vals,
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

    def list_adjudication_tasks(self, project_id: int) -> list[dict[str, Any]]:
        with self._connect() as conn:
            has_tasks = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks'"
            ).fetchone()
            if not has_tasks:
                return []

            _, user_col, label_col = self._annotation_columns(conn)
            task_rows = conn.execute(
                """
                SELECT id, external_id, redacted_text, is_golden, golden_label,
                       required_annotations, consensus_status, consensus_label
                FROM tasks
                WHERE project_id = ? AND consensus_status = 'needs_adjudication'
                ORDER BY id ASC
                """,
                (project_id,),
            ).fetchall()

            results: list[dict[str, Any]] = []
            for t in task_rows:
                anns = conn.execute(
                    f"""
                    SELECT {user_col} AS argilla_user_id,
                           {label_col} AS primary_label,
                           qa_passed,
                           submitted_at
                    FROM annotations
                    WHERE task_id = ?
                    ORDER BY id ASC
                    """,
                    (t["id"],),
                ).fetchall()
                results.append(
                    {
                        **dict(t),
                        "annotations": [dict(a) for a in anns],
                    }
                )
            return results

    def adjudicate_task(
        self,
        *,
        project_id: int,
        task_id: int,
        final_label: str,
        rate_inr: float = 4.5,
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            t = conn.execute(
                "SELECT id, redacted_text, is_golden, golden_label FROM tasks WHERE id = ? AND project_id = ?",
                (task_id, project_id),
            ).fetchone()
            if not t:
                raise ValueError(f"Task {task_id} not found in project {project_id}")

            _, user_col, label_col = self._annotation_columns(conn)
            conn.execute(
                """
                UPDATE tasks
                SET consensus_label = ?, consensus_status = 'adjudicated'
                WHERE id = ? AND project_id = ?
                """,
                (final_label, task_id, project_id),
            )

            matching_anns = conn.execute(
                f"""
                SELECT {user_col} AS argilla_user_id, submitted_at
                FROM annotations
                WHERE task_id = ? AND {label_col} = ?
                ORDER BY id ASC
                """,
                (task_id, final_label),
            ).fetchall()

            is_golden = bool(t["is_golden"])
            expected_label = t["golden_label"]
            qa_passed = (not is_golden) or (final_label == expected_label)
            payout_inr = round(rate_inr, 2) if qa_passed else 0.0

            for ann in matching_anns:
                conn.execute(
                    """
                    INSERT INTO completed_tasks (
                        project_id, task_id, annotator_email, clean_text,
                        human_label, is_golden, expected_label, qa_passed,
                        payout_inr, payout_status, submitted_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?)
                    ON CONFLICT(project_id, task_id) DO UPDATE SET
                        human_label = excluded.human_label,
                        qa_passed = excluded.qa_passed,
                        payout_inr = excluded.payout_inr
                    """,
                    (
                        project_id,
                        task_id,
                        ann["argilla_user_id"],
                        t["redacted_text"] or "",
                        final_label,
                        int(is_golden),
                        expected_label,
                        int(qa_passed),
                        payout_inr,
                        ann["submitted_at"] or now,
                    ),
                )

        return {
            "status": "adjudicated",
            "project_id": project_id,
            "task_id": task_id,
            "final_label": final_label,
            "promoted_annotators": [a["argilla_user_id"] for a in matching_anns],
        }

    def get_annotator_stats(self, project_id: int | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT
                t.project_id,
                t.annotator_email,
                u.username,
                u.full_name,
                u.upi_id,
                COALESCE(u.nda_signed, 0) AS nda_signed,
                CASE WHEN u.verified_at IS NOT NULL THEN 1 ELSE 0 END AS kyc_verified,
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
                u.username, u.full_name, u.upi_id, u.nda_signed, u.verified_at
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
                COALESCE(u.nda_signed, 0) AS nda_signed,
                CASE WHEN u.verified_at IS NOT NULL THEN 1 ELSE 0 END AS kyc_verified,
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
                u.username, u.full_name, u.upi_id, u.nda_signed, u.verified_at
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
        tds_rate_pct: float = 0.0,
        min_golden_accuracy_pct: float = 85.0,
    ) -> dict[str, Any]:
        paid_at = datetime.now(timezone.utc).isoformat()
        conn = self._connect()
        conn.isolation_level = None
        try:
            conn.execute("BEGIN IMMEDIATE")

            ann = conn.execute(
                """
                SELECT active, nda_signed, verified_at, upi_id
                FROM annotators
                WHERE argilla_user_id = ?
                """,
                (argilla_user_id,),
            ).fetchone()

            if not ann:
                conn.execute("COMMIT")
                return {
                    "status": "annotator_not_registered",
                    "project_id": project_id,
                    "argilla_user_id": argilla_user_id,
                }

            if not ann["active"] or not ann["nda_signed"] or not ann["verified_at"]:
                conn.execute("COMMIT")
                return {
                    "status": "compliance_gate_failed",
                    "project_id": project_id,
                    "argilla_user_id": argilla_user_id,
                    "active": bool(ann["active"]),
                    "nda_signed": bool(ann["nda_signed"]),
                    "kyc_verified": bool(ann["verified_at"]),
                }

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

            safe_tds_pct = max(0.0, min(float(tds_rate_pct), 100.0))
            tds_amount_inr = round(amount_inr * (safe_tds_pct / 100.0), 2)
            net_amount_inr = round(amount_inr - tds_amount_inr, 2)

            cur = conn.execute(
                """
                INSERT INTO payout_batches (
                    project_id, argilla_user_id, task_count, amount_inr,
                    gross_amount_inr, tds_rate_pct, tds_amount_inr, net_amount_inr,
                    payment_ref, paid_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    project_id,
                    argilla_user_id,
                    task_count,
                    net_amount_inr,
                    amount_inr,
                    safe_tds_pct,
                    tds_amount_inr,
                    net_amount_inr,
                    payment_ref,
                    paid_at,
                ),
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
            "gross_amount_inr": amount_inr,
            "tds_rate_pct": safe_tds_pct,
            "tds_amount_inr": tds_amount_inr,
            "net_amount_inr": net_amount_inr,
            "amount_inr": net_amount_inr,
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
                COALESCE(b.gross_amount_inr, b.amount_inr) AS gross_amount_inr,
                COALESCE(b.tds_rate_pct, 0.0) AS tds_rate_pct,
                COALESCE(b.tds_amount_inr, 0.0) AS tds_amount_inr,
                COALESCE(b.net_amount_inr, b.amount_inr) AS net_amount_inr,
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