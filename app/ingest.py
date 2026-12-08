# app/ingest.py
import hashlib
import json
import re
from datetime import datetime, timezone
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


def compute_content_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def ingest_batch(
    project_id: int,
    records: list[dict[str, Any]],
    task_type: str = "classification",
    overlap_ratio: float = 0.15,
) -> dict[str, int]:
    """
    Idempotently ingests records into SQLite.
    - Deduplicates by (project_id, external_id) and (project_id, content_hash).
    - Assigns required_annotations=2 on `overlap_ratio` of non-golden tasks for IAA.
    """
    now = datetime.now(timezone.utc).isoformat()
    inserted = 0
    skipped_duplicates = 0

    with get_conn() as conn:
        for idx, rec in enumerate(records):
            ext_id = str(rec.get("external_id") or rec.get("id") or f"row_{idx}")
            is_golden = 1 if rec.get("is_golden") else 0
            golden_label = rec.get("golden_label")

            # Redact PII across all string fields in payload
            clean_payload = {
                k: redact_pii(v) if isinstance(v, str) else v
                for k, v in rec.items()
                if k not in {"is_golden", "golden_label"}
            }
            primary_text = (
                clean_payload.get("text")
                or clean_payload.get("prompt")
                or clean_payload.get("transcript")
                or json.dumps(clean_payload, ensure_ascii=False)
            )
            c_hash = compute_content_hash(clean_payload)

            # 15% of non-golden rows get double-annotated for Inter-Annotator Agreement
            needs_overlap = (not is_golden) and (
                int(c_hash[:4], 16) % 100 < int(overlap_ratio * 100)
            )
            req_annotations = 2 if needs_overlap else 1

            cur = conn.execute(
                """
                INSERT OR IGNORE INTO tasks (
                    project_id, external_id, content_hash, task_type,
                    payload_json, redacted_text, is_golden, golden_label,
                    required_annotations, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    project_id,
                    ext_id,
                    c_hash,
                    task_type,
                    json.dumps(clean_payload, ensure_ascii=False),
                    primary_text,
                    is_golden,
                    golden_label,
                    req_annotations,
                    now,
                ),
            )
            if cur.rowcount == 1:
                inserted += 1
            else:
                skipped_duplicates += 1

    return {"inserted": inserted, "skipped_duplicates": skipped_duplicates}