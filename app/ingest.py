import argparse
import os
import re
from pathlib import Path
from typing import Any

import yaml
from label_studio_sdk import LabelStudio

SAMPLE_ASSAMESE_BATCH = [
    {
        "raw_text": "মই যোৱাকালি এটা অৰ্ডাৰ দিছিলো, মোৰ ফোন নম্বৰ 9864012345, কেতিয়া পাম?",
        "is_golden": False,
        "expected_label": None,
    },
    {
        "raw_text": "UPI payment fail hol kintu account pora 500 taka katise! Call 7002198765 or david@okaxis.",
        "is_golden": True,  # Hidden benchmark task to verify annotator accuracy
        "expected_label": "Payment_Issue",
    },
    {
        "raw_text": "Product tu ekdom kharab ahise, box tu fota asil.",
        "is_golden": False,
        "expected_label": None,
    },
    {
        "raw_text": "Delivery boy bohut bhal asil, time t bostu dilu. Dhonyobad!",
        "is_golden": False,
        "expected_label": None,
    },
    {
        "raw_text": "Amar order #4412 etiyao dispatch hua nai kio? Number 8811045678.",
        "is_golden": True,  # Second hidden benchmark task
        "expected_label": "Order_Inquiry",
    },
]


def load_yaml_config(config_path: str) -> dict[str, Any]:
    return yaml.safe_load(Path(config_path).read_text(encoding="utf-8"))


def scrub_pii(text: str, pii_patterns: list[dict[str, str]]) -> str:
    cleaned = text
    for rule in pii_patterns:
        cleaned = re.sub(rule["pattern"], rule["replacement"], cleaned)
    return cleaned


def predict_intent(clean_text: str, rules: dict[str, list[str]], default_label: str) -> str:
    lowered = clean_text.lower()
    for label, keywords in rules.items():
        if any(kw.lower() in lowered for kw in keywords):
            return label
    return default_label


def run_ingestion(config_path: str) -> None:
    cfg = load_yaml_config(config_path)
    ls_url = os.getenv("LABEL_STUDIO_URL", "http://localhost:8080")
    api_key = os.environ["LABEL_STUDIO_API_KEY"]
    project_id = int(cfg["project_id"])

    client = LabelStudio(base_url=ls_url, api_key=api_key)

    tasks_payload: list[dict[str, Any]] = []
    for item in SAMPLE_ASSAMESE_BATCH:
        clean_text = scrub_pii(item["raw_text"], cfg.get("pii_patterns", []))
        prelabel = predict_intent(
            clean_text,
            cfg.get("prelabel_rules", {}),
            cfg.get("default_label", "General_Feedback"),
        )
        tasks_payload.append(
            {
                "data": {
                    "clean_text": clean_text,
                    "is_golden": item["is_golden"],
                    "expected_label": item["expected_label"],
                },
                "predictions": [
                    {
                        "model_version": "config-heuristic-v1",
                        "result": [
                            {
                                "from_name": "intent",
                                "to_name": "text",
                                "type": "choices",
                                "value": {"choices": [prelabel]},
                            }
                        ],
                    }
                ],
            }
        )

    client.projects.import_tasks(id=project_id, request=tasks_payload)
    print(f"[INGEST] Pushed {len(tasks_payload)} PII-scrubbed tasks to Project #{project_id} ({cfg['project_name']}).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ingest & pre-label regional tasks into Label Studio")
    parser.add_argument("--config", default="configs/assamese_pilot.yaml", help="Path to project YAML config")
    args = parser.parse_args()
    run_ingestion(args.config)