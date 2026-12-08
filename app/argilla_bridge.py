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
    query = rg.Query(filter=rg.Filter(("status", "==", "completed")))
    for record in dataset.records(query=query):
        responses = record.responses["intent"] if "intent" in record.responses else []
        if not responses:
            continue
        latest_resp = responses[-1]
        human_label = latest_resp.value
        if not human_label:
            continue

        meta = record.metadata or {}
        raw_golden = meta.get("is_golden", False)
        if isinstance(raw_golden, str):
            is_golden = raw_golden.strip().lower() in {"1", "true", "yes"}
        else:
            is_golden = bool(raw_golden)

        user_id = str(latest_resp.user_id) if latest_resp.user_id else "user_unknown"
        task_id = int(meta.get("source_task_id") or 0)
        if task_id == 0 and record.id is not None:
            task_id = abs(hash(str(record.id))) % 1_000_000_000

        rows.append(
            {
                "task_id": task_id,
                "annotator_email": user_id,
                "clean_text": (record.fields or {}).get("clean_text", ""),
                "human_label": str(human_label),
                "is_golden": is_golden,
                "expected_label": meta.get("expected_label"),
            }
        )
    return rows