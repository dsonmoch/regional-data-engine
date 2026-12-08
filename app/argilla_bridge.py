import os
from tabnanny import check
from typing import Any
import argilla as rg


DEFAULT_LABELS = ["Order_Inquiry", "Complaint", "Payment_Issue", "General_Feedback"]


def get_argilla_client() -> rg.Argilla:
    api_url = os.getenv("ARGILLA_API_URL", "http://localhost:6900")
    api_key = os.getenv("ARGILLA_API_KEY", "argilla.apikey")
    return rg.Argilla(api_url=api_url, api_key=api_key)


def ensure_intent_dataset(
    client: rg.Argilla,
    dataset_name: str,
    workspace: str,
    labels: list[str] | None = None,
) -> rg.Dataset:
    ws = client.workspaces(name=workspace)
    if ws is None:
        ws = client.workspaces.add(rg.Workspace(name=workspace))

    existing = client.datasets(name=dataset_name, workspace=ws.name)
    if existing is not None:
        return existing

    settings = rg.Settings(
        fields=[
            rg.TextField(name="clean_text", title="PII-Scrubbed Customer Message"),
        ],
        questions=[
            rg.LabelQuestion(
                name="intent",
                title="Select Customer Intent",
                labels=labels or DEFAULT_LABELS,
            )
        ],
        metadata=[
            rg.IntegerMetadataProperty(name="project_id", title="Project ID"),
            rg.IntegerMetadataProperty(name="source_task_id", title="Source Task ID"),
            rg.TermsMetadataProperty(name="is_golden", title="Is Golden Benchmark"),
            rg.TermsMetadataProperty(name="expected_label", title="Expected Label"),
        ],
        distribution=rg.TaskDistribution(min_submitted=2),
    )
    dataset = rg.Dataset(name=dataset_name, workspace=ws.name, settings=settings)
    return dataset.create()


def push_records_to_argilla(
    *,
    dataset: rg.Dataset,
    project_id: int,
    records: list[dict[str, Any]],
) -> int:
    argilla_records: list[rg.Record] = []
    for idx, item in enumerate(records, start=1):
        task_id = int(item.get("task_id", idx))
        is_golden = bool(item.get("is_golden", False))
        expected_label = item.get("expected_label")

        metadata: dict[str, Any] = {
            "project_id": project_id,
            "source_task_id": task_id,
            "is_golden": "true" if is_golden else "false",
        }
        if expected_label:
            metadata["expected_label"] = str(expected_label)

        suggestions = []
        if item.get("prelabel"):
            suggestions.append(
                rg.Suggestion(
                    question_name="intent",
                    value=str(item["prelabel"]),
                    agent="config-heuristic-v1",
                )
            )

        argilla_records.append(
            rg.Record(
                id=task_id,
                fields={"clean_text": item["clean_text"]},
                metadata=metadata,
                suggestions=suggestions,
            )
        )

    if argilla_records:
        dataset.records.log(argilla_records)
    return len(argilla_records)


def fetch_submitted_responses(dataset: rg.Dataset) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for record in dataset.records():
        intent_responses = [
            resp
            for resp in record.responses
            if getattr(resp, "question_name", None) == "intent" and resp.value
        ]
        if not intent_responses:
            continue

        meta = record.metadata or {}
        raw_golden = meta.get("is_golden", False)
        if isinstance(raw_golden, str):
            is_golden = raw_golden.strip().lower() in {"1", "true", "yes"}
        else:
            is_golden = bool(raw_golden)

        raw_task_id = meta.get("source_task_id") or meta.get("task_id") or 0
        task_id = int(raw_task_id)
        if task_id == 0 and record.id is not None:
            task_id = abs(hash(str(record.id))) % 1_000_000_000

        clean_text = (record.fields or {}).get("clean_text") or (record.fields or {}).get("text", "")

        for resp in intent_responses:
            user_id = str(resp.user_id) if resp.user_id else "user_unknown"
            rows.append(
                {
                    "task_id": task_id,
                    "annotator_email": user_id,
                    "clean_text": clean_text,
                    "human_label": str(resp.value),
                    "is_golden": is_golden,
                    "expected_label": meta.get("expected_label"),
                }
            )
    return rows