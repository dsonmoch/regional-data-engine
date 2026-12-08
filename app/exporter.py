# app/exporter.py
import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from app.db import get_conn
from app.ingest import has_unredacted_pii
from app.qa import compute_cohens_kappa, resolve_task_consensus


def export_project_deliverable(project_id: int, export_dir: str = "exports") -> dict:
    resolve_task_consensus(project_id)
    kappa_metrics = compute_cohens_kappa(project_id)

    with get_conn() as conn:
        project = conn.execute(
            "SELECT * FROM projects WHERE id = ?", (project_id,)
        ).fetchone()
        if not project:
            raise ValueError(f"Project {project_id} not found")

        rows = conn.execute(
            """
            SELECT t.id AS task_id, t.external_id, t.task_type, t.payload_json,
                   t.redacted_text, t.consensus_label,
                   MAX(a.submitted_at) AS submitted_at
            FROM tasks t
            JOIN annotations a ON a.task_id = t.id
            WHERE t.project_id = ?
              AND t.is_golden = 0
              AND t.consensus_status = 'agreed'
              AND a.qa_passed = 1
            GROUP BY t.id
            ORDER BY t.id ASC
            """,
            (project_id,),
        ).fetchall()

    Path(export_dir).mkdir(parents=True, exist_ok=True)
    slug = project["name"].lower().replace(" ", "_")
    jsonl_path = Path(export_dir) / f"{slug}_deliverable.jsonl"
    manifest_path = Path(export_dir) / f"{slug}_manifest.json"

    label_counts: Counter[str] = Counter()
    lines: list[str] = []

    for r in rows:
        payload = json.loads(r["payload_json"])
        label = r["consensus_label"]
        label_counts[label] += 1

        if r["task_type"] == "rlhf_preference":
            chosen = payload["response_a"] if label == "A" else payload["response_b"]
            rejected = payload["response_b"] if label == "A" else payload["response_a"]
            record = {
                "task_id": r["task_id"],
                "external_id": r["external_id"],
                "prompt": payload["prompt"],
                "chosen": chosen,
                "rejected": rejected,
                "submitted_at": r["submitted_at"],
            }
        else:
            record = {
                "task_id": r["task_id"],
                "external_id": r["external_id"],
                "text": r["redacted_text"],
                "label": label,
                "submitted_at": r["submitted_at"],
            }

        serialized = json.dumps(record, ensure_ascii=False)
        if has_unredacted_pii(serialized):
            raise ValueError(f"Unredacted PII detected in task_id={r['task_id']}")
        lines.append(serialized)

    content = ("\n".join(lines) + "\n") if lines else ""
    jsonl_path.write_text(content, encoding="utf-8")
    sha256 = hashlib.sha256(content.encode("utf-8")).hexdigest()

    manifest = {
        "project_id": project_id,
        "project_name": project["name"],
        "client_name": project["client_name"],
        "task_type": project["task_type"],
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "deliverable_file": jsonl_path.name,
        "exported_count": len(lines),
        "label_distribution": dict(label_counts),
        "quality_metrics": kappa_metrics,
        "sha256": sha256,
    }
    manifest_path.write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    return {
        "project_id": project_id,
        "client_name": project["client_name"],
        "exported_count": len(lines),
        "file_path": str(jsonl_path),
        "manifest_path": str(manifest_path),
        "quality_metrics": kappa_metrics,
        "sha256": sha256,
    }