import json
import os
from pathlib import Path
from typing import Any

import yaml
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

from app.repository import AnnotationRepository

app = FastAPI(title="Regional Data Factory — QA & Payout Engine", version="0.1.0")
repo = AnnotationRepository(db_path=os.getenv("DB_PATH", "data/operations.db"))
CONFIG_DIR = Path(os.getenv("CONFIG_DIR", "configs"))


class ProjectConfig(BaseModel):
    project_id: int
    project_name: str
    client_name: str
    payout_per_task_inr: float
    min_golden_accuracy_pct: float = 85.0


def load_project_config(project_id: int) -> ProjectConfig:
    for cfg_file in CONFIG_DIR.glob("*.yaml"):
        data = yaml.safe_load(cfg_file.read_text(encoding="utf-8"))
        if data and int(data.get("project_id", -1)) == project_id:
            return ProjectConfig(**data)
    raise HTTPException(status_code=404, detail=f"No YAML config found for project_id={project_id}")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/webhook/label-studio")
async def label_studio_webhook(request: Request) -> dict[str, Any]:
    payload = await request.json()
    action = payload.get("action")

    if action not in {"ANNOTATION_CREATED", "ANNOTATION_UPDATED"}:
        return {"status": "ignored", "action": action}

    task = payload.get("task", {})
    annotation = payload.get("annotation", {})
    project = payload.get("project", {})

    project_id = int(project.get("id") or task.get("project") or 1)
    cfg = load_project_config(project_id)

    results = annotation.get("result", [])
    if not results:
        return {"status": "skipped_empty_annotation", "task_id": task.get("id")}

    # Extract single-choice label from Label Studio payload
    choices = results[0].get("value", {}).get("choices", [])
    human_label = choices[0] if choices else "UNLABELED"

    task_data = task.get("data", {})
    completed_by = annotation.get("completed_by")
    if isinstance(completed_by, dict):
        annotator_email = completed_by.get("email") or f"user_{completed_by.get('id', 'unknown')}"
    elif completed_by is not None:
        annotator_email = f"user_{completed_by}"
    else:
        annotator_email = "user_unknown"

    raw_golden = task_data.get("is_golden", False)
    if isinstance(raw_golden, str):
        is_golden = raw_golden.strip().lower() in {"1", "true", "yes"}
    else:
        is_golden = bool(raw_golden)

    record = repo.upsert_annotation(
        project_id=project_id,
        task_id=int(task["id"]),
        annotator_email=annotator_email,
        clean_text=task_data.get("clean_text", ""),
        human_label=human_label,
        is_golden=is_golden,
        expected_label=task_data.get("expected_label"),
        rate_inr=cfg.payout_per_task_inr,
    )

    return {"status": "recorded", **record}


@app.get("/stats")
def annotator_stats(project_id: int | None = None) -> dict[str, Any]:
    stats = repo.get_annotator_stats(project_id=project_id)
    if project_id is not None:
        cfg = load_project_config(project_id)
        for row in stats:
            acc = row.get("golden_accuracy_pct")
            row["meets_qa_threshold"] = True if acc is None else acc >= cfg.min_golden_accuracy_pct
    return {"annotators": stats}


@app.post("/export/{project_id}")
def export_client_dataset(project_id: int) -> dict[str, Any]:
    cfg = load_project_config(project_id)
    records = repo.fetch_deliverable_records(project_id=project_id)

    export_dir = Path("exports")
    export_dir.mkdir(parents=True, exist_ok=True)
    output_path = export_dir / f"{cfg.project_name.lower()}_deliverable.jsonl"

    with output_path.open("w", encoding="utf-8") as f:
        for item in records:
            f.write(json.dumps(item, ensure_ascii=False) + "\n")

    return {
        "project_id": project_id,
        "client_name": cfg.client_name,
        "exported_count": len(records),
        "file_path": str(output_path),
    }