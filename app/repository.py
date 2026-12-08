import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ALL_PERMISSIONS = [
    "settle_payouts",
    "manage_projects",
    "manage_annotators",
    "adjudicate_qa",
    "export_and_backup",
    "manage_users",
]

DEFAULT_ADMIN_PERMISSIONS = {
    "settle_payouts": False,
    "manage_projects": True,
    "manage_annotators": True,
    "adjudicate_qa": True,
    "export_and_backup": False,
    "manage_users": False,
}

OWNER_PERMISSIONS = {perm: True for perm in ALL_PERMISSIONS}


def _hash_password_raw(password: str, salt: str | None = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(salt_hex),
        120_000,
    )
    return f"{salt_hex}${dk.hex()}"


def _verify_password_raw(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, expected_hex = stored_hash.split("$", 1)
    except ValueError:
        return False
    candidate = _hash_password_raw(password, salt=salt_hex).split("$", 1)[1]
    return hmac.compare_digest(candidate, expected_hex)


def hash_password(password: str, salt: str | None = None) -> str:
    return _hash_password_raw(password, salt=salt)


def verify_password(password: str, stored_hash: str) -> bool:
    return _verify_password_raw(password, stored_hash)


def normalize_permissions(
    role: str, raw_perms: dict[str, Any] | str | None
) -> dict[str, bool]:
    if role == "owner":
        return dict(OWNER_PERMISSIONS)

    parsed: dict[str, Any] = {}
    if isinstance(raw_perms, str) and raw_perms.strip():
        try:
            parsed = json.loads(raw_perms)
        except json.JSONDecodeError:
            parsed = {}
    elif isinstance(raw_perms, dict):
        parsed = raw_perms

    merged = dict(DEFAULT_ADMIN_PERMISSIONS)
    for perm in ALL_PERMISSIONS:
        if perm == "manage_users":
            merged[perm] = False
        elif perm in parsed:
            merged[perm] = bool(parsed[perm])
    return merged


class AnnotationRepository:
    def __init__(self, db_path: str = "data/operations.db") -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()
        self.ensure_bootstrap_owner()

    @staticmethod
    def hash_password(password: str, salt: str | None = None) -> str:
        return _hash_password_raw(password, salt=salt)

    @staticmethod
    def verify_password(password: str, stored_hash: str) -> bool:
        return _verify_password_raw(password, stored_hash)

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
                    kyc_verified INTEGER NOT NULL DEFAULT 0,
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

                CREATE TABLE IF NOT EXISTS panel_users (
                    username TEXT PRIMARY KEY,
                    full_name TEXT NOT NULL,
                    role TEXT NOT NULL CHECK (role IN ('owner', 'admin')),
                    password_hash TEXT NOT NULL,
                    permissions_json TEXT NOT NULL DEFAULT '{}',
                    active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_tasks_annotator
                ON completed_tasks (project_id, annotator_email);

                CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                actor TEXT NOT NULL,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
                );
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
                        kyc_verified INTEGER NOT NULL DEFAULT 0,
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
            if "kyc_verified" not in annotator_cols:
                conn.execute(
                    "ALTER TABLE annotators ADD COLUMN kyc_verified INTEGER NOT NULL DEFAULT 0;"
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

            panel_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(panel_users);").fetchall()
            }
            if "permissions_json" not in panel_cols:
                conn.execute(
                    "ALTER TABLE panel_users ADD COLUMN permissions_json TEXT NOT NULL DEFAULT '{}';"
                )

            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_tasks_payout_status
                ON completed_tasks (project_id, annotator_email, payout_status);
                """
            )

    def _serialize_panel_user(
        self, row: dict[str, Any], include_password: bool = False
    ) -> dict[str, Any]:
        out = {
            "username": row["username"],
            "full_name": row["full_name"],
            "role": row["role"],
            "active": bool(row["active"]),
            "permissions": normalize_permissions(row["role"], row.get("permissions_json")),
            "created_at": row["created_at"],
        }
        if include_password and "password_hash" in row:
            out["password_hash"] = row["password_hash"]
        return out

    def ensure_bootstrap_owner(self) -> None:
        with self._connect() as conn:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM panel_users").fetchone()
            if row and row["cnt"] == 0:
                owner_user = os.getenv("OWNER_USERNAME", "davidson").strip()
                owner_pass = os.getenv("OWNER_PASSWORD", "ChangeMe123!").strip()
                owner_name = os.getenv("OWNER_FULL_NAME", "Davidson Mochahari").strip()
                conn.execute(
                    """
                    INSERT INTO panel_users (
                        username, full_name, role, password_hash, permissions_json, active, created_at
                    )
                    VALUES (?, ?, 'owner', ?, ?, 1, ?)
                    """,
                    (
                        owner_user,
                        owner_name,
                        self.hash_password(owner_pass),
                        json.dumps(OWNER_PERMISSIONS),
                        datetime.now(timezone.utc).isoformat(),
                    ),
                )

    def get_panel_user(self, username: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT username, full_name, role, password_hash, permissions_json, active, created_at
                FROM panel_users
                WHERE username = ?
                """,
                (username.strip(),),
            ).fetchone()
            return self._serialize_panel_user(dict(row), include_password=True) if row else None

    def list_panel_users(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT username, full_name, role, permissions_json, active, created_at
                FROM panel_users
                ORDER BY role DESC, username ASC
                """
            ).fetchall()
            return [self._serialize_panel_user(dict(r), include_password=False) for r in rows]

    def create_panel_user(
        self,
        username: str,
        full_name: str,
        role: str,
        password: str,
        permissions: dict[str, bool] | None = None,
    ) -> dict[str, Any]:
        if role not in ("owner", "admin"):
            raise ValueError("Role must be 'owner' or 'admin'")
        now = datetime.now(timezone.utc).isoformat()
        perms = normalize_permissions(role, permissions)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO panel_users (
                    username, full_name, role, password_hash, permissions_json, active, created_at
                )
                VALUES (?, ?, ?, ?, ?, 1, ?)
                """,
                (
                    username.strip(),
                    full_name.strip(),
                    role,
                    self.hash_password(password),
                    json.dumps(perms),
                    now,
                ),
            )
        return {
            "username": username.strip(),
            "full_name": full_name.strip(),
            "role": role,
            "active": True,
            "permissions": perms,
            "created_at": now,
        }

    def update_panel_user_permissions(
        self, username: str, permissions: dict[str, bool]
    ) -> dict[str, Any] | None:
        existing = self.get_panel_user(username)
        if not existing:
            return None
        perms = normalize_permissions(existing["role"], permissions)
        with self._connect() as conn:
            conn.execute(
                "UPDATE panel_users SET permissions_json = ? WHERE username = ?",
                (json.dumps(perms), username.strip()),
            )
        return self.get_panel_user(username)

    def set_panel_user_active(self, username: str, active: bool) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE panel_users SET active = ? WHERE username = ?",
                (1 if active else 0, username.strip()),
            )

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
        created_at = datetime.now(timezone.utc).isoformat()
        verified_at = created_at if (nda_signed and kyc_verified) else None
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO annotators (
                    argilla_user_id, username, full_name, upi_id,
                    active, created_at, nda_signed, kyc_verified, verified_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(argilla_user_id) DO UPDATE SET
                    username = excluded.username,
                    full_name = excluded.full_name,
                    upi_id = excluded.upi_id,
                    active = excluded.active,
                    nda_signed = excluded.nda_signed,
                    kyc_verified = excluded.kyc_verified,
                    verified_at = COALESCE(excluded.verified_at, annotators.verified_at)
                """,
                (
                    argilla_user_id,
                    username,
                    full_name,
                    upi_id,
                    int(active),
                    created_at,
                    int(nda_signed),
                    int(kyc_verified),
                    verified_at,
                ),
            )
        return {
            "argilla_user_id": argilla_user_id,
            "username": username,
            "full_name": full_name,
            "upi_id": upi_id,
            "active": bool(active),
            "nda_signed": bool(nda_signed),
            "kyc_verified": bool(kyc_verified),
        }

    def list_annotators(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    argilla_user_id, username, full_name, upi_id,
                    active, nda_signed, kyc_verified, verified_at, created_at
                FROM annotators
                ORDER BY created_at DESC
                """
            ).fetchall()
            return [
                {
                    **dict(row),
                    "active": bool(row["active"]),
                    "nda_signed": bool(row["nda_signed"]),
                    "kyc_verified": bool(row["kyc_verified"]),
                }
                for row in rows
            ]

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

    def log_audit(
        self,
        *,
        event_type: str,
        actor: str,
        details: dict[str, Any] | str | None = None,
    ) -> int:
        created_at = datetime.now(timezone.utc).isoformat()
        if isinstance(details, str):
            details_json = details
        else:
            details_json = json.dumps(details or {})

        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO audit_logs (event_type, actor, details_json, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (event_type, actor, details_json, created_at),
            )
            return int(cur.lastrowid)

    def list_audit_logs(self, limit: int = 35) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 500))
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, event_type, actor, details_json AS details, created_at
                FROM audit_logs
                ORDER BY id DESC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()
            return [dict(row) for row in rows]