from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import re
from typing import Any

from app.db import get_conn

PHONE_RE = re.compile(r"(?:\+91[\-\s]?)?[6-9]\d{9}\b")
EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
AADHAAR_RE = re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")
PAN_RE = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")


def redact_pii(text: str) -> str:
    text = PHONE_RE.sub("[PHONE_REDACTED]", text)
    text = EMAIL_RE.sub("[EMAIL_REDACTED]", text)
    text = AADHAAR_RE.sub("[ID_REDACTED]", text)
    text = PAN_RE.sub("[PAN_REDACTED]", text)
    return text


def has_unredacted_pii(text: str) -> bool:
    return bool(
        PHONE_RE.search(text)
        or EMAIL_RE.search(text)
        or AADHAAR_RE.search(text)
        or PAN_RE.search(text)
    )


def _redact_value(val: Any) -> Any:
    if isinstance(val, str):
        return redact_pii(val)
    if isinstance(val, dict):
        return {k: _redact_value(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_redact_value(item) for item in val]
    return val


def compute_content_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def ingest_batch(
    project_id: int,
    records: list[dict[str, Any]],
    task_type: str = "classification",
    overlap_ratio: float = 0.15,
    db_path: str | None = None,
) -> dict[str, int]:
    """
    Idempotently ingests records into SQLite `tasks` table.
    - Deduplicates against existing project tasks by `external_ref` or canonical payload hash.
    - Sets `required_overlap = 2` on `overlap_ratio` of non-golden tasks for IAA.
    """
    now = datetime.now(timezone.utc).isoformat()
    inserted = 0
    skipped_duplicates = 0

    with get_conn(db_path) as conn:
        proj_row = conn.execute(
            "SELECT overlap_count FROM projects WHERE id = ?", (int(project_id),)
        ).fetchone()
        base_overlap = int(proj_row["overlap_count"]) if proj_row else 1

        existing_refs = {
            str(r["external_ref"]).strip()
            for r in conn.execute(
                "SELECT external_ref FROM tasks WHERE project_id = ? AND external_ref != ''",
                (int(project_id),),
            ).fetchall()
        }
        existing_hashes = {
            compute_content_hash(json.loads(r["payload_json"] or "{}"))
            for r in conn.execute(
                "SELECT payload_json FROM tasks WHERE project_id = ?",
                (int(project_id),),
            ).fetchall()
        }

        for idx, rec in enumerate(records):
            ext_ref = str(
                rec.get("external_ref") or rec.get("external_id") or rec.get("id") or f"row_{idx}"
            ).strip()
            is_golden = 1 if rec.get("is_golden") else 0
            expected_label = rec.get("expected_label") or rec.get("golden_label")

            raw_payload = (
                dict(rec["payload"])
                if isinstance(rec.get("payload"), dict)
                else {
                    k: v
                    for k, v in rec.items()
                    if k
                    not in {
                        "external_ref",
                        "external_id",
                        "id",
                        "is_golden",
                        "expected_label",
                        "golden_label",
                        "required_overlap",
                    }
                }
            )
            if "task_type" not in raw_payload and task_type:
                raw_payload["task_type"] = task_type

            clean_payload = _redact_value(raw_payload)
            c_hash = compute_content_hash(clean_payload)

            if (ext_ref and ext_ref in existing_refs) or (c_hash in existing_hashes):
                skipped_duplicates += 1
                continue

            needs_overlap = (not is_golden) and (
                int(c_hash[:4], 16) % 100 < int(overlap_ratio * 100)
            )
            req_overlap = max(base_overlap, 2 if needs_overlap else 1)

            conn.execute(
                """
                INSERT INTO tasks (
                    project_id, external_ref, payload_json, is_golden,
                    expected_label, required_overlap, status, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
                """,
                (
                    int(project_id),
                    ext_ref,
                    json.dumps(clean_payload, ensure_ascii=False),
                    is_golden,
                    str(expected_label).strip() if expected_label is not None else None,
                    req_overlap,
                    now,
                ),
            )
            if ext_ref:
                existing_refs.add(ext_ref)
            existing_hashes.add(c_hash)
            inserted += 1

    return {"inserted": inserted, "skipped_duplicates": skipped_duplicates}