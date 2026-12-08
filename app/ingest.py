import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from typing import Any

import yaml

from app.argilla_bridge import (
    ensure_intent_dataset,
    get_argilla_client,
    push_records_to_argilla,
)
from app.repository import AnnotationRepository

SAMPLE_ASSAMESE_BATCH: list[dict[str, Any]] = [
    {
        "task_id": 1,
        "raw_text": "মই যোৱাকালি এটা অৰ্ডাৰ দিছিলো, মোৰ ফোন নম্বৰ 9864012345, কেতিয়া পাম?",
        "is_golden": False,
        "expected_label": None,
    },
    {
        "task_id": 2,
        "raw_text": "UPI payment fail hol kintu account pora 500 taka katise! Call 7002198765 or david@okaxis.",
        "is_golden": True,
        "expected_label": "Payment_Issue",
    },
    {
        "task_id": 3,
        "raw_text": "Product tu ekdom kharab ahise, box tu fota asil.",
        "is_golden": False,
        "expected_label": None,
    },
    {
        "task_id": 4,
        "raw_text": "Delivery boy bohut bhal asil, time t bostu dilu. Dhonyobad!",
        "is_golden": False,
        "expected_label": None,
    },
    {
        "task_id": 5,
        "raw_text": "Amar order #4412 etiyao dispatch hua nai kio? Number 8811045678.",
        "is_golden": True,
        "expected_label": "Order_Inquiry",
    },
]


def _get_by_path(obj: Any, path: str) -> Any:
    cur = obj
    for part in path.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def _extract_raw_items(payload: Any, records_path: str | None) -> list[Any]:
    if records_path:
        target = _get_by_path(payload, records_path)
        if not isinstance(target, list):
            raise ValueError(f"Expected list at records_path='{records_path}'")
        return target
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ("records", "data", "items", "tasks", "rows"):
            if isinstance(payload.get(key), list):
                return payload[key]
        return [payload]
    raise ValueError("Unsupported JSON root structure")


def _coerce_task_id(raw_id: Any, fallback_index: int) -> int:
    if raw_id is None:
        return fallback_index
    try:
        return int(raw_id)
    except (TypeError, ValueError):
        digest = hashlib.sha256(str(raw_id).encode("utf-8")).hexdigest()
        return (int(digest[:12], 16) % 900_000_000) + 1


def _coerce_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "y"}
    return False


def load_client_records(
    file_path: str, mapping: dict[str, Any] | None = None
) -> list[dict[str, Any]]:
    mapping = mapping or {}
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Input file not found: {file_path}")

    if path.suffix.lower() == ".jsonl":
        raw_items = [
            json.loads(line)
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
    else:
        payload = json.loads(path.read_text(encoding="utf-8"))
        raw_items = _extract_raw_items(payload, mapping.get("records_path"))

    text_candidates = mapping.get(
        "text_candidates",
        ["text", "clean_text", "raw_text", "transcript", "utterance", "message"],
    )
    id_candidates = mapping.get("id_candidates", ["task_id", "id", "utterance_id"])
    golden_field = mapping.get("golden_field", "is_golden")
    expected_label_field = mapping.get("expected_label_field", "expected_label")

    normalized: list[dict[str, Any]] = []
    for idx, raw in enumerate(raw_items, start=1):
        if not isinstance(raw, dict):
            continue

        text_val = next(
            (
                _get_by_path(raw, cand)
                for cand in text_candidates
                if isinstance(_get_by_path(raw, cand), str)
                and _get_by_path(raw, cand).strip()
            ),
            None,
        )
        if not text_val:
            continue

        raw_id = next(
            (
                _get_by_path(raw, cand)
                for cand in id_candidates
                if _get_by_path(raw, cand) is not None
            ),
            idx,
        )
        expected_raw = _get_by_path(raw, expected_label_field)

        normalized.append(
            {
                "task_id": _coerce_task_id(raw_id, idx),
                "raw_text": text_val.strip(),
                "is_golden": _coerce_bool(_get_by_path(raw, golden_field)),
                "expected_label": str(expected_raw) if expected_raw is not None else None,
            }
        )

    return normalized


def load_yaml_config(config_path: str) -> dict[str, Any]:
    return yaml.safe_load(Path(config_path).read_text(encoding="utf-8"))


def scrub_pii(text: str, pii_patterns: list[dict[str, str]]) -> str:
    cleaned = text
    for rule in pii_patterns:
        cleaned = re.sub(rule["pattern"], rule["replacement"], cleaned)
    return cleaned


def predict_intent(
    clean_text: str, rules: dict[str, list[str]], default_label: str
) -> str:
    lowered = clean_text.lower()
    for label, keywords in rules.items():
        if any(kw.lower() in lowered for kw in keywords):
            return label
    return default_label


def run_ingestion(config_path: str, input_file: str | None = None) -> None:
    cfg = load_yaml_config(config_path)
    project_id = int(cfg["project_id"])
    workspace = cfg.get("argilla_workspace", "assam_intent_p3")
    dataset_name = cfg.get(
        "argilla_dataset", f"{cfg['project_name'].lower()}_batch_1"
    )
    labels = cfg.get("labels")

    source_path = input_file or cfg.get("input_file")
    if source_path:
        records = load_client_records(source_path, cfg.get("input_mapping"))
        source_label = source_path
    else:
        records = SAMPLE_ASSAMESE_BATCH
        source_label = "SAMPLE_ASSAMESE_BATCH"

    client = get_argilla_client()
    dataset = ensure_intent_dataset(
        client=client,
        dataset_name=dataset_name,
        workspace=workspace,
        labels=labels,
    )

    prepared_records: list[dict[str, Any]] = []
    for item in records:
        clean_text = scrub_pii(item["raw_text"], cfg.get("pii_patterns", []))
        prelabel = predict_intent(
            clean_text,
            cfg.get("prelabel_rules", {}),
            cfg.get("default_label", "General_Feedback"),
        )
        prepared_records.append(
            {
                "task_id": item["task_id"],
                "clean_text": clean_text,
                "prelabel": prelabel,
                "is_golden": item["is_golden"],
                "expected_label": item["expected_label"],
            }
        )

    pushed = push_records_to_argilla(
        dataset=dataset,
        project_id=project_id,
        records=prepared_records,
    )

    repo = AnnotationRepository(db_path=os.getenv("DB_PATH", "data/operations.db"))
    batch_id = repo.record_ingestion_batch(
        project_id=project_id,
        dataset_name=dataset_name,
        workspace=workspace,
        task_count=pushed,
    )
    print(
        f"[INGEST] Batch #{batch_id}: pushed {pushed} PII-scrubbed tasks from '{source_label}' "
        f"to Argilla dataset '{dataset_name}' (workspace='{workspace}', Project #{project_id})."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Ingest & pre-label regional tasks into Argilla"
    )
    parser.add_argument(
        "--config",
        default="configs/assamese_pilot.yaml",
        help="Path to project YAML config",
    )
    parser.add_argument(
        "--input-file",
        default=None,
        help="Optional path to client .json or .jsonl batch file",
    )
    args = parser.parse_args()
    run_ingestion(args.config, input_file=args.input_file)