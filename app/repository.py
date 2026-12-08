from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
import secrets
from typing import Any

from app.db import get_conn, init_db

ALL_PERMISSIONS: tuple[str, ...] = (
    "settle_payouts",
    "manage_projects",
    "manage_annotators",
    "adjudicate_qa",
    "export_and_backup",
    "manage_users",
)

OWNER_PERMISSIONS: dict[str, bool] = {key: True for key in ALL_PERMISSIONS}

DEFAULT_ADMIN_PERMISSIONS: dict[str, bool] = {
    "settle_payouts": False,
    "manage_projects": True,
    "manage_annotators": True,
    "adjudicate_qa": True,
    "export_and_backup": False,
    "manage_users": False,
}


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_now_iso() -> str:
    return _utc_now().isoformat()


def hash_password(password: str, iterations: int = 200_000) -> str:
    if not password or len(password) < 6:
        raise ValueError("Password must be at least 6 characters long")
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations
    )
    return f"pbkdf2_sha256${iterations}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not password or not stored_hash:
        return False
    try:
        scheme, iters_str, salt, expected_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iters_str)
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def normalize_permissions(role: str, raw_perms: dict[str, Any] | None = None) -> dict[str, bool]:
    clean_role = role.strip().lower()
    if clean_role == "owner":
        return dict(OWNER_PERMISSIONS)
    if clean_role == "annotator":
        return {}
    base = dict(DEFAULT_ADMIN_PERMISSIONS)
    if isinstance(raw_perms, dict):
        for key in ALL_PERMISSIONS:
            if key in raw_perms:
                base[key] = bool(raw_perms[key])
    return base


class Repository:
    def __init__(self, db_path: str | None = None) -> None:
        self.db_path = db_path or os.getenv("DB_PATH", "data/operations.db")
        init_db(self.db_path)

    def _conn(self):
        return get_conn(self.db_path)

    @staticmethod
    def _serialize_user(row: Any, include_hash: bool = False) -> dict[str, Any]:
        data = dict(row)
        data["permissions"] = json.loads(data.pop("permissions_json", "{}") or "{}")
        data["must_change_password"] = bool(data.get("must_change_password", 0))
        data["nda_signed"] = bool(data.get("nda_signed", 0))
        data["kyc_verified"] = bool(data.get("kyc_verified", 0))
        data["active"] = bool(data.get("active", 1))
        if not include_hash:
            data.pop("password_hash", None)
        return data

    # -------------------- Audit Logging --------------------
    def log_audit(
        self,
        event_type: str,
        actor: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        now_iso = _utc_now_iso()
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO audit_logs (event_type, actor, details_json, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (event_type, actor, json.dumps(details or {}, ensure_ascii=False), now_iso),
            )

    def list_audit_logs(self, limit: int = 35) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 500))
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT id, event_type, actor, details_json, created_at
                FROM audit_logs
                ORDER BY id DESC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()
            out: list[dict[str, Any]] = []
            for r in rows:
                item = dict(r)
                item["details"] = json.loads(item.pop("details_json", "{}") or "{}")
                out.append(item)
            return out

    # -------------------- Users & Auth --------------------
    def create_user(
        self,
        *,
        username: str,
        full_name: str,
        role: str,
        password: str,
        must_change_password: bool = True,
        permissions: dict[str, Any] | None = None,
        phone: str = "",
        upi_id: str = "",
        bank_account_last4: str = "",
        ifsc_code: str = "",
        nda_signed: bool = False,
        kyc_verified: bool = False,
        active: bool = True,
    ) -> dict[str, Any]:
        clean_username = username.strip().lower()
        clean_role = role.strip().lower()
        if clean_role not in ("owner", "admin", "annotator"):
            raise ValueError("Role must be 'owner', 'admin', or 'annotator'")
        if not clean_username:
            raise ValueError("Username cannot be empty")
        if not full_name.strip():
            raise ValueError("Full name cannot be empty")

        now_iso = _utc_now_iso()
        perms = normalize_permissions(clean_role, permissions)
        pw_hash = hash_password(password)

        with self._conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO users (
                    username, full_name, role, password_hash, must_change_password,
                    permissions_json, phone, upi_id, bank_account_last4, ifsc_code,
                    nda_signed, kyc_verified, active, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    clean_username,
                    full_name.strip(),
                    clean_role,
                    pw_hash,
                    int(must_change_password),
                    json.dumps(perms),
                    phone.strip(),
                    upi_id.strip(),
                    bank_account_last4.strip()[:4],
                    ifsc_code.strip().upper(),
                    int(nda_signed),
                    int(kyc_verified),
                    int(active),
                    now_iso,
                    now_iso,
                ),
            )
            user_id = int(cur.lastrowid)
        user = self.get_user_by_id(user_id)
        assert user is not None
        return user

    def get_user_by_username(
        self, username: str, include_hash: bool = False
    ) -> dict[str, Any] | None:
        with self._conn() as conn:
            row = conn.execute(
                "SELECT * FROM users WHERE username = ?", (username.strip().lower(),)
            ).fetchone()
            return self._serialize_user(row, include_hash=include_hash) if row else None

    def get_user_by_id(
        self, user_id: int, include_hash: bool = False
    ) -> dict[str, Any] | None:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            return self._serialize_user(row, include_hash=include_hash) if row else None

    def list_users(self, role: str | None = None) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if role:
                rows = conn.execute(
                    "SELECT * FROM users WHERE role = ? ORDER BY id ASC",
                    (role.strip().lower(),),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM users ORDER BY id ASC").fetchall()
            return [self._serialize_user(r) for r in rows]

    def update_user_permissions(
        self, username: str, permissions: dict[str, Any]
    ) -> dict[str, Any] | None:
        target = self.get_user_by_username(username)
        if not target:
            return None
        if target["role"] == "owner":
            perms = dict(OWNER_PERMISSIONS)
        elif target["role"] == "annotator":
            perms = {}
        else:
            perms = normalize_permissions("admin", permissions)

        now_iso = _utc_now_iso()
        with self._conn() as conn:
            conn.execute(
                "UPDATE users SET permissions_json = ?, updated_at = ? WHERE username = ?",
                (json.dumps(perms), now_iso, target["username"]),
            )
        return self.get_user_by_username(target["username"])

    def set_user_active(self, username: str, active: bool) -> dict[str, Any] | None:
        target = self.get_user_by_username(username)
        if not target:
            return None
        now_iso = _utc_now_iso()
        with self._conn() as conn:
            conn.execute(
                "UPDATE users SET active = ?, updated_at = ? WHERE username = ?",
                (int(active), now_iso, target["username"]),
            )
        return self.get_user_by_username(target["username"])

    def admin_update_annotator_compliance(
        self,
        username: str,
        *,
        full_name: str | None = None,
        phone: str | None = None,
        upi_id: str | None = None,
        nda_signed: bool | None = None,
        kyc_verified: bool | None = None,
        active: bool | None = None,
    ) -> dict[str, Any] | None:
        target = self.get_user_by_username(username)
        if not target:
            return None

        new_name = full_name.strip() if full_name is not None else target["full_name"]
        new_phone = phone.strip() if phone is not None else target["phone"]
        new_upi = upi_id.strip() if upi_id is not None else target["upi_id"]
        new_nda = int(nda_signed) if nda_signed is not None else int(target["nda_signed"])
        new_kyc = int(kyc_verified) if kyc_verified is not None else int(target["kyc_verified"])
        new_active = int(active) if active is not None else int(target["active"])
        now_iso = _utc_now_iso()

        with self._conn() as conn:
            conn.execute(
                """
                UPDATE users
                SET full_name = ?, phone = ?, upi_id = ?,
                    nda_signed = ?, kyc_verified = ?, active = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    new_name,
                    new_phone,
                    new_upi,
                    new_nda,
                    new_kyc,
                    new_active,
                    now_iso,
                    target["id"],
                ),
            )
        return self.get_user_by_id(target["id"])

    def reset_user_password(
        self, username: str, temp_password: str, require_change: bool = True
    ) -> dict[str, Any] | None:
        target = self.get_user_by_username(username)
        if not target:
            return None
        pw_hash = hash_password(temp_password)
        now_iso = _utc_now_iso()
        with self._conn() as conn:
            conn.execute(
                """
                UPDATE users
                SET password_hash = ?, must_change_password = ?, updated_at = ?
                WHERE id = ?
                """,
                (pw_hash, int(require_change), now_iso, target["id"]),
            )
        return self.get_user_by_id(target["id"])

    def change_own_password(
        self, user_id: int, current_password: str, new_password: str
    ) -> dict[str, Any]:
        if not new_password or len(new_password) < 8:
            raise ValueError("New password must be at least 8 characters long")
        existing = self.get_user_by_id(user_id, include_hash=True)
        if not existing:
            raise ValueError("User not found")
        if not verify_password(current_password, existing["password_hash"]):
            raise ValueError("Current password is incorrect")

        now_iso = _utc_now_iso()
        with self._conn() as conn:
            conn.execute(
                """
                UPDATE users
                SET password_hash = ?, must_change_password = 0, updated_at = ?
                WHERE id = ?
                """,
                (hash_password(new_password), now_iso, user_id),
            )
        updated = self.get_user_by_id(user_id)
        assert updated is not None
        return updated

    def update_own_profile(
        self,
        user_id: int,
        *,
        full_name: str,
        phone: str,
        upi_id: str,
        bank_account_last4: str = "",
        ifsc_code: str = "",
    ) -> dict[str, Any]:
        if not full_name.strip():
            raise ValueError("Full name cannot be empty")
        now_iso = _utc_now_iso()
        with self._conn() as conn:
            conn.execute(
                """
                UPDATE users
                SET full_name = ?, phone = ?, upi_id = ?,
                    bank_account_last4 = ?, ifsc_code = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    full_name.strip(),
                    phone.strip(),
                    upi_id.strip(),
                    bank_account_last4.strip()[:4],
                    ifsc_code.strip().upper(),
                    now_iso,
                    user_id,
                ),
            )
        updated = self.get_user_by_id(user_id)
        assert updated is not None
        return updated

    # -------------------- Projects & Assignments --------------------
    def create_project(
        self,
        *,
        name: str,
        client_name: str,
        task_type: str = "classification",
        guidelines_md: str = "",
        labels: list[str] | None = None,
        rate_per_task_inr: float = 4.5,
        min_golden_accuracy_pct: float = 85.0,
        overlap_count: int = 2,
    ) -> dict[str, Any]:
        now_iso = _utc_now_iso()
        clean_labels = [str(x).strip() for x in (labels or []) if str(x).strip()]
        with self._conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO projects (
                    name, client_name, task_type, guidelines_md, labels_json,
                    rate_per_task_inr, min_golden_accuracy_pct, overlap_count,
                    active, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (
                    name.strip(),
                    client_name.strip(),
                    task_type.strip(),
                    guidelines_md.strip(),
                    json.dumps(clean_labels, ensure_ascii=False),
                    float(rate_per_task_inr),
                    float(min_golden_accuracy_pct),
                    max(1, int(overlap_count)),
                    now_iso,
                ),
            )
            pid = int(cur.lastrowid)
        proj = self.get_project(pid)
        assert proj is not None
        return proj

    def get_project(self, project_id: int) -> dict[str, Any] | None:
        with self._conn() as conn:
            row = conn.execute(
                "SELECT * FROM projects WHERE id = ?", (project_id,)
            ).fetchone()
            if not row:
                return None
            data = dict(row)
            data["labels"] = json.loads(data.pop("labels_json", "[]") or "[]")
            data["active"] = bool(data["active"])
            return data

    def list_projects(self) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT p.*,
                       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS total_tasks,
                       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'open') AS open_tasks,
                       (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'disputed') AS disputed_tasks,
                       (SELECT COUNT(*) FROM project_assignments pa WHERE pa.project_id = p.id) AS assigned_workers
                FROM projects p
                ORDER BY p.id DESC
                """
            ).fetchall()
            out: list[dict[str, Any]] = []
            for r in rows:
                item = dict(r)
                item["labels"] = json.loads(item.pop("labels_json", "[]") or "[]")
                item["active"] = bool(item["active"])
                out.append(item)
            return out

    def assign_users_to_project(self, project_id: int, user_ids: list[int]) -> int:
        now_iso = _utc_now_iso()
        added = 0
        with self._conn() as conn:
            for uid in set(int(u) for u in user_ids):
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO project_assignments (project_id, user_id, assigned_at)
                    VALUES (?, ?, ?)
                    """,
                    (project_id, uid, now_iso),
                )
                added += cur.rowcount
        return added

    def list_project_assignments(self, project_id: int) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT u.id, u.username, u.full_name, u.role, u.upi_id,
                       u.nda_signed, u.kyc_verified, u.active, pa.assigned_at
                FROM project_assignments pa
                JOIN users u ON u.id = pa.user_id
                WHERE pa.project_id = ?
                ORDER BY u.full_name ASC
                """,
                (project_id,),
            ).fetchall()
            return [
                {
                    **dict(r),
                    "nda_signed": bool(r["nda_signed"]),
                    "kyc_verified": bool(r["kyc_verified"]),
                    "active": bool(r["active"]),
                }
                for r in rows
            ]

    # -------------------- Tasks, Leases & Annotations --------------------
    def import_tasks(
        self,
        project_id: int,
        items: list[dict[str, Any]],
        default_overlap: int = 2,
    ) -> int:
        now_iso = _utc_now_iso()
        inserted = 0
        with self._conn() as conn:
            for item in items:
                payload = item.get("payload")
                if payload is None:
                    payload = {
                        k: v
                        for k, v in item.items()
                        if k not in ("external_ref", "is_golden", "expected_label", "required_overlap")
                    }
                is_golden = int(bool(item.get("is_golden", False)))
                expected_label = item.get("expected_label")
                req_overlap = int(item.get("required_overlap") or default_overlap)
                ext_ref = str(item.get("external_ref") or "").strip()

                conn.execute(
                    """
                    INSERT INTO tasks (
                        project_id, external_ref, payload_json, is_golden,
                        expected_label, required_overlap, status, created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
                    """,
                    (
                        project_id,
                        ext_ref,
                        json.dumps(payload, ensure_ascii=False),
                        is_golden,
                        str(expected_label).strip() if expected_label is not None else None,
                        max(1, req_overlap),
                        now_iso,
                    ),
                )
                inserted += 1
        return inserted

    def claim_next_task(
        self, *, project_id: int, user_id: int, lease_minutes: int = 15
    ) -> dict[str, Any] | None:
        now = _utc_now()
        now_iso = now.isoformat()
        lease_until = (now + timedelta(minutes=lease_minutes)).isoformat()

        with self._conn() as conn:
            assigned = conn.execute(
                "SELECT 1 FROM project_assignments WHERE project_id = ? AND user_id = ?",
                (project_id, user_id),
            ).fetchone()
            if not assigned:
                raise PermissionError("You are not assigned to this project")

            conn.execute("DELETE FROM task_leases WHERE leased_until < ?", (now_iso,))

            active_lease_row = conn.execute(
                """
                SELECT t.*
                FROM tasks t
                JOIN task_leases l ON l.task_id = t.id
                WHERE t.project_id = ? AND l.user_id = ? AND t.status = 'open'
                LIMIT 1
                """,
                (project_id, user_id),
            ).fetchone()

            row = active_lease_row or conn.execute(
                """
                SELECT t.*
                FROM tasks t
                WHERE t.project_id = ?
                  AND t.status = 'open'
                  AND NOT EXISTS (
                      SELECT 1 FROM annotations a WHERE a.task_id = t.id AND a.user_id = ?
                  )
                  AND (
                      (SELECT COUNT(*) FROM annotations a WHERE a.task_id = t.id) +
                      (SELECT COUNT(*) FROM task_leases l WHERE l.task_id = t.id AND l.user_id != ?)
                  ) < t.required_overlap
                ORDER BY t.is_golden DESC, t.id ASC
                LIMIT 1
                """,
                (project_id, user_id, user_id),
            ).fetchone()

            if not row:
                return None

            conn.execute(
                """
                INSERT INTO task_leases (task_id, user_id, leased_until)
                VALUES (?, ?, ?)
                ON CONFLICT(task_id, user_id) DO UPDATE SET leased_until = excluded.leased_until
                """,
                (row["id"], user_id, lease_until),
            )

            task = dict(row)
            task["payload"] = json.loads(task.pop("payload_json"))
            task["is_golden"] = bool(task["is_golden"])
            task.pop("expected_label", None)
            task["leased_until"] = lease_until
            return task

    def submit_or_edit_annotation(
        self,
        *,
        task_id: int,
        user_id: int,
        human_label: str,
        notes: str = "",
        time_spent_sec: int = 0,
    ) -> dict[str, Any]:
        clean_label = human_label.strip()
        if not clean_label:
            raise ValueError("Label cannot be empty")
        now_iso = _utc_now_iso()

        with self._conn() as conn:
            task = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
            if not task:
                raise ValueError("Task not found")

            existing_ann = conn.execute(
                "SELECT * FROM annotations WHERE task_id = ? AND user_id = ?",
                (task_id, user_id),
            ).fetchone()
            if existing_ann and existing_ann["payout_status"] == "paid":
                raise ValueError("Cannot edit an annotation that has already been paid")

            proj = conn.execute(
                "SELECT rate_per_task_inr FROM projects WHERE id = ?", (task["project_id"],)
            ).fetchone()
            rate_inr = float(proj["rate_per_task_inr"]) if proj else 0.0

            is_golden = int(task["is_golden"])
            golden_passed: int | None = None
            payout_status = "pending"

            if is_golden and task["expected_label"] is not None:
                passed = clean_label == str(task["expected_label"]).strip()
                golden_passed = 1 if passed else 0
                payout_status = "approved" if passed else "rejected"

            conn.execute(
                """
                INSERT INTO annotations (
                    project_id, task_id, user_id, human_label, notes,
                    time_spent_sec, is_golden, golden_passed, rate_inr,
                    payout_status, submitted_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(task_id, user_id) DO UPDATE SET
                    human_label = excluded.human_label,
                    notes = excluded.notes,
                    time_spent_sec = excluded.time_spent_sec,
                    golden_passed = excluded.golden_passed,
                    payout_status = excluded.payout_status,
                    submitted_at = excluded.submitted_at
                """,
                (
                    task["project_id"],
                    task_id,
                    user_id,
                    clean_label,
                    notes.strip(),
                    max(0, int(time_spent_sec)),
                    is_golden,
                    golden_passed,
                    rate_inr,
                    payout_status,
                    now_iso,
                ),
            )
            conn.execute(
                "DELETE FROM task_leases WHERE task_id = ? AND user_id = ?", (task_id, user_id)
            )

            # Re-evaluate consensus if task is not already manually adjudicated
            if task["status"] != "adjudicated":
                subs = conn.execute(
                    "SELECT human_label FROM annotations WHERE task_id = ?", (task_id,)
                ).fetchall()
                if len(subs) >= int(task["required_overlap"]):
                    labels = [s["human_label"] for s in subs]
                    if len(set(labels)) == 1:
                        conn.execute(
                            "UPDATE tasks SET status = 'consensus', final_label = ? WHERE id = ?",
                            (labels[0], task_id),
                        )
                        conn.execute(
                            """
                            UPDATE annotations SET payout_status = 'approved'
                            WHERE task_id = ? AND payout_status = 'pending'
                            """,
                            (task_id,),
                        )
                    else:
                        conn.execute("UPDATE tasks SET status = 'disputed' WHERE id = ?", (task_id,))
                        conn.execute(
                            """
                            UPDATE annotations SET payout_status = 'pending'
                            WHERE task_id = ? AND payout_status = 'approved' AND is_golden = 0
                            """,
                            (task_id,),
                        )

        return {"status": "saved", "task_id": task_id, "human_label": clean_label}

    def list_disputed_tasks(self, project_id: int) -> list[dict[str, Any]]:
        with self._conn() as conn:
            tasks = conn.execute(
                """
                SELECT * FROM tasks
                WHERE project_id = ? AND status = 'disputed'
                ORDER BY id ASC
                """,
                (project_id,),
            ).fetchall()
            out: list[dict[str, Any]] = []
            for t in tasks:
                item = dict(t)
                item["payload"] = json.loads(item.pop("payload_json", "{}") or "{}")
                subs = conn.execute(
                    """
                    SELECT a.user_id, u.username, u.full_name, a.human_label, a.notes
                    FROM annotations a
                    JOIN users u ON u.id = a.user_id
                    WHERE a.task_id = ?
                    """,
                    (t["id"],),
                ).fetchall()
                item["submissions"] = [dict(s) for s in subs]
                out.append(item)
            return out

    def adjudicate_task(
        self, *, project_id: int, task_id: int, final_label: str
    ) -> dict[str, Any]:
        clean_label = final_label.strip()
        with self._conn() as conn:
            task = conn.execute(
                "SELECT * FROM tasks WHERE id = ? AND project_id = ?", (task_id, project_id)
            ).fetchone()
            if not task:
                raise ValueError("Task not found in project")

            conn.execute(
                "UPDATE tasks SET status = 'adjudicated', final_label = ? WHERE id = ?",
                (clean_label, task_id),
            )
            conn.execute(
                """
                UPDATE annotations
                SET payout_status = CASE
                    WHEN payout_status = 'paid' THEN 'paid'
                    WHEN human_label = ? THEN 'approved'
                    ELSE 'rejected'
                END
                WHERE task_id = ?
                """,
                (clean_label, task_id),
            )
        return {"status": "adjudicated", "task_id": task_id, "final_label": clean_label}

    # -------------------- Metrics, Worker Portal & Payouts --------------------
    def get_worker_dashboard(self, user_id: int) -> dict[str, Any]:
        with self._conn() as conn:
            projects = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT p.id, p.name, p.client_name, p.task_type, p.guidelines_md,
                           p.labels_json, p.rate_per_task_inr, p.min_golden_accuracy_pct,
                           (
                               SELECT COUNT(*) FROM tasks t
                               WHERE t.project_id = p.id AND t.status = 'open'
                                 AND NOT EXISTS (
                                     SELECT 1 FROM annotations a WHERE a.task_id = t.id AND a.user_id = ?
                                 )
                           ) AS remaining_tasks,
                           (
                               SELECT COUNT(*) FROM annotations a
                               WHERE a.project_id = p.id AND a.user_id = ?
                           ) AS completed_by_me
                    FROM projects p
                    JOIN project_assignments pa ON pa.project_id = p.id
                    WHERE pa.user_id = ? AND p.active = 1
                    ORDER BY p.id DESC
                    """,
                    (user_id, user_id, user_id),
                ).fetchall()
            ]
            for p in projects:
                p["labels"] = json.loads(p.pop("labels_json", "[]") or "[]")

            summary = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_submitted,
                    SUM(CASE WHEN payout_status = 'approved' THEN rate_inr ELSE 0 END) AS approved_unpaid_inr,
                    SUM(CASE WHEN payout_status = 'pending' THEN rate_inr ELSE 0 END) AS pending_review_inr,
                    SUM(CASE WHEN payout_status = 'paid' THEN rate_inr ELSE 0 END) AS paid_inr,
                    SUM(CASE WHEN is_golden = 1 THEN 1 ELSE 0 END) AS golden_total,
                    SUM(CASE WHEN is_golden = 1 AND golden_passed = 1 THEN 1 ELSE 0 END) AS golden_passed
                FROM annotations
                WHERE user_id = ?
                """,
                (user_id,),
            ).fetchone()

            recent = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT a.id, a.task_id, a.project_id, p.name AS project_name,
                           p.labels_json, t.payload_json, a.human_label, a.notes,
                           a.rate_inr, a.payout_status, a.submitted_at, t.status AS task_status
                    FROM annotations a
                    JOIN tasks t ON t.id = a.task_id
                    JOIN projects p ON p.id = a.project_id
                    WHERE a.user_id = ?
                    ORDER BY a.id DESC
                    LIMIT 30
                    """,
                    (user_id,),
                ).fetchall()
            ]
            for r in recent:
                r["payload"] = json.loads(r.pop("payload_json", "{}") or "{}")
                r["labels"] = json.loads(r.pop("labels_json", "[]") or "[]")
                r["editable"] = r["payout_status"] != "paid"

            batches = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT pb.*, p.name AS project_name
                    FROM payout_batches pb
                    JOIN projects p ON p.id = pb.project_id
                    WHERE pb.user_id = ?
                    ORDER BY pb.id DESC
                    """,
                    (user_id,),
                ).fetchall()
            ]

        s = dict(summary) if summary else {}
        g_tot = int(s.get("golden_total") or 0)
        g_pass = int(s.get("golden_passed") or 0)
        golden_acc = round((g_pass / g_tot) * 100, 1) if g_tot > 0 else None

        return {
            "projects": projects,
            "metrics": {
                "total_submitted": int(s.get("total_submitted") or 0),
                "approved_unpaid_inr": round(float(s.get("approved_unpaid_inr") or 0), 2),
                "pending_review_inr": round(float(s.get("pending_review_inr") or 0), 2),
                "paid_inr": round(float(s.get("paid_inr") or 0), 2),
                "golden_accuracy_pct": golden_acc,
                "golden_total": g_tot,
            },
            "recent_submissions": recent,
            "payout_batches": batches,
        }

    def get_annotator_stats(self, project_id: int | None = None) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if project_id is not None:
                rows = conn.execute(
                    """
                    SELECT
                        u.id AS user_id,
                        u.username,
                        u.full_name,
                        u.upi_id,
                        u.nda_signed,
                        u.kyc_verified,
                        COUNT(a.id) AS total_submitted,
                        SUM(CASE WHEN a.is_golden = 1 THEN 1 ELSE 0 END) AS golden_total,
                        SUM(CASE WHEN a.is_golden = 1 AND a.golden_passed = 1 THEN 1 ELSE 0 END) AS golden_passed,
                        SUM(CASE WHEN a.payout_status != 'rejected' THEN a.rate_inr ELSE 0 END) AS total_earned_inr,
                        SUM(CASE WHEN a.payout_status = 'approved' THEN a.rate_inr ELSE 0 END) AS unpaid_payout_inr,
                        SUM(CASE WHEN a.payout_status = 'paid' THEN a.rate_inr ELSE 0 END) AS paid_payout_inr
                    FROM users u
                    LEFT JOIN annotations a ON a.user_id = u.id AND a.project_id = ?
                    WHERE u.role = 'annotator'
                    GROUP BY u.id
                    ORDER BY u.id ASC
                    """,
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT
                        u.id AS user_id,
                        u.username,
                        u.full_name,
                        u.upi_id,
                        u.nda_signed,
                        u.kyc_verified,
                        COUNT(a.id) AS total_submitted,
                        SUM(CASE WHEN a.is_golden = 1 THEN 1 ELSE 0 END) AS golden_total,
                        SUM(CASE WHEN a.is_golden = 1 AND a.golden_passed = 1 THEN 1 ELSE 0 END) AS golden_passed,
                        SUM(CASE WHEN a.payout_status != 'rejected' THEN a.rate_inr ELSE 0 END) AS total_earned_inr,
                        SUM(CASE WHEN a.payout_status = 'approved' THEN a.rate_inr ELSE 0 END) AS unpaid_payout_inr,
                        SUM(CASE WHEN a.payout_status = 'paid' THEN a.rate_inr ELSE 0 END) AS paid_payout_inr
                    FROM users u
                    LEFT JOIN annotations a ON a.user_id = u.id
                    WHERE u.role = 'annotator'
                    GROUP BY u.id
                    ORDER BY u.id ASC
                    """
                ).fetchall()

            out: list[dict[str, Any]] = []
            for r in rows:
                d = dict(r)
                g_tot = int(d.pop("golden_total") or 0)
                g_pass = int(d.pop("golden_passed") or 0)
                d["golden_accuracy_pct"] = (
                    round((g_pass / g_tot) * 100, 1) if g_tot > 0 else None
                )
                d["total_earned_inr"] = round(float(d.get("total_earned_inr") or 0), 2)
                d["unpaid_payout_inr"] = round(float(d.get("unpaid_payout_inr") or 0), 2)
                d["paid_payout_inr"] = round(float(d.get("paid_payout_inr") or 0), 2)
                d["nda_signed"] = bool(d["nda_signed"])
                d["kyc_verified"] = bool(d["kyc_verified"])
                out.append(d)
            return out

    def get_unpaid_payouts(self, project_id: int | None = None) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if project_id is not None:
                rows = conn.execute(
                    """
                    SELECT
                        a.project_id,
                        u.id AS user_id,
                        u.username,
                        u.full_name,
                        u.upi_id,
                        COUNT(a.id) AS unpaid_tasks,
                        SUM(a.rate_inr) AS unpaid_inr
                    FROM annotations a
                    JOIN users u ON u.id = a.user_id
                    WHERE a.payout_status = 'approved' AND a.project_id = ?
                    GROUP BY a.project_id, u.id
                    ORDER BY unpaid_inr DESC
                    """,
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT
                        a.project_id,
                        u.id AS user_id,
                        u.username,
                        u.full_name,
                        u.upi_id,
                        COUNT(a.id) AS unpaid_tasks,
                        SUM(a.rate_inr) AS unpaid_inr
                    FROM annotations a
                    JOIN users u ON u.id = a.user_id
                    WHERE a.payout_status = 'approved'
                    GROUP BY a.project_id, u.id
                    ORDER BY unpaid_inr DESC
                    """
                ).fetchall()
            return [
                {**dict(r), "unpaid_inr": round(float(r["unpaid_inr"] or 0), 2)}
                for r in rows
            ]

    def settle_payout(
        self,
        *,
        project_id: int,
        user_id: int,
        payment_ref: str,
        settled_by: str,
        tds_rate_pct: float = 0.0,
    ) -> dict[str, Any]:
        if not payment_ref.strip():
            raise ValueError("Payment reference / UTR is required")
        now_iso = _utc_now_iso()

        with self._conn() as conn:
            user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not user:
                raise ValueError("Annotator user not found")

            rows = conn.execute(
                """
                SELECT id, rate_inr FROM annotations
                WHERE project_id = ? AND user_id = ? AND payout_status = 'approved'
                """,
                (project_id, user_id),
            ).fetchall()
            if not rows:
                raise ValueError("No approved unpaid annotations found for settlement")

            gross = round(sum(float(r["rate_inr"] or 0) for r in rows), 2)
            tds = round(gross * (max(0.0, float(tds_rate_pct)) / 100.0), 2)
            net = round(max(0.0, gross - tds), 2)

            cur = conn.execute(
                """
                INSERT INTO payout_batches (
                    project_id, user_id, task_count, gross_inr, tds_inr, net_inr,
                    upi_id_snapshot, payment_ref, settled_by, settled_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    project_id,
                    user_id,
                    len(rows),
                    gross,
                    tds,
                    net,
                    user["upi_id"] or "",
                    payment_ref.strip(),
                    settled_by,
                    now_iso,
                ),
            )
            batch_id = int(cur.lastrowid)
            ids = [int(r["id"]) for r in rows]
            placeholders = ",".join("?" for _ in ids)
            conn.execute(
                f"""
                UPDATE annotations
                SET payout_status = 'paid', payout_batch_id = ?
                WHERE id IN ({placeholders})
                """,
                [batch_id, *ids],
            )

        return {
            "status": "settled",
            "batch_id": batch_id,
            "project_id": project_id,
            "user_id": user_id,
            "task_count": len(rows),
            "gross_inr": gross,
            "tds_inr": tds,
            "net_inr": net,
            "payment_ref": payment_ref.strip(),
        }

    def list_payout_batches(self, project_id: int | None = None) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if project_id is not None:
                rows = conn.execute(
                    """
                    SELECT pb.*, u.username, u.full_name
                    FROM payout_batches pb
                    JOIN users u ON u.id = pb.user_id
                    WHERE pb.project_id = ?
                    ORDER BY pb.id DESC
                    """,
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT pb.*, u.username, u.full_name
                    FROM payout_batches pb
                    JOIN users u ON u.id = pb.user_id
                    ORDER BY pb.id DESC
                    """
                ).fetchall()
            return [dict(r) for r in rows]

    def fetch_deliverable_records(self, project_id: int) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT
                    t.id AS task_id,
                    t.external_ref,
                    t.payload_json,
                    t.final_label AS label,
                    t.status AS task_status,
                    MAX(a.submitted_at) AS submitted_at
                FROM tasks t
                LEFT JOIN annotations a ON a.task_id = t.id
                WHERE t.project_id = ?
                  AND t.status IN ('consensus', 'adjudicated')
                  AND t.final_label IS NOT NULL
                GROUP BY t.id
                ORDER BY t.id ASC
                """,
                (project_id,),
            ).fetchall()
            out: list[dict[str, Any]] = []
            for r in rows:
                item = dict(r)
                payload = json.loads(item.pop("payload_json", "{}") or "{}")
                item["payload"] = payload
                item["text"] = payload.get("text") or payload.get("prompt") or ""
                out.append(item)
            return out