from __future__ import annotations

import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx

from app.ingest import compute_content_hash, redact_pii

SUPPORTED_EXTENSIONS = (".jsonl", ".json", ".csv", ".txt")
AUDIO_EXTENSIONS = (".wav", ".mp3", ".m4a", ".ogg", ".flac")
ALLOWED_FORMATS = ("auto", "jsonl", "json", "csv", "txt", "audio_files")
MAX_REMOTE_BYTES = int(os.getenv("MAX_REMOTE_SOURCE_BYTES", str(25 * 1024 * 1024)))
SKIP_PAYLOAD_KEYS = {
    "external_ref",
    "external_id",
    "id",
    "is_golden",
    "expected_label",
    "golden_label",
    "required_overlap",
}


def _normalize_google_drive_url(raw_url: str) -> str:
    cleaned = raw_url.strip()
    match = re.search(r"/file/d/([a-zA-Z0-9_-]+)", cleaned)
    if match:
        return f"https://drive.google.com/uc?export=download&id={match.group(1)}"

    parsed = urlparse(cleaned)
    if "drive.google.com" in parsed.netloc:
        qs_id = parse_qs(parsed.query).get("id", [None])[0]
        if qs_id:
            return f"https://drive.google.com/uc?export=download&id={qs_id}"
    return cleaned


def _parse_s3_uri(uri: str) -> tuple[str, str]:
    trimmed = uri.strip()
    if trimmed.startswith("s3://"):
        without_scheme = trimmed[5:]
        bucket, _, prefix = without_scheme.partition("/")
        if bucket.strip():
            return bucket.strip(), prefix.lstrip("/")
    raise ValueError("S3 URI must use the format s3://bucket-name/prefix/")


def _get_s3_client():
    import boto3

    return boto3.client(
        "s3",
        region_name=os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION") or None,
        endpoint_url=os.getenv("S3_ENDPOINT_URL") or None,
    )


def resolve_media_url(raw_url: str, expires_in: int = 1800) -> str:
    cleaned = (raw_url or "").strip()
    if not cleaned.startswith("s3://"):
        return cleaned
    bucket, key = _parse_s3_uri(cleaned)
    client = _get_s3_client()
    return client.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": key},
        ExpiresIn=expires_in,
    )


def _scrub_value(val: Any) -> Any:
    if isinstance(val, str):
        return redact_pii(val)
    if isinstance(val, dict):
        return {k: _scrub_value(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_scrub_value(item) for item in val]
    return val


def _resolve_format(filename: str, file_format: str) -> str:
    fmt = (file_format or "auto").strip().lower()
    if fmt not in ALLOWED_FORMATS:
        raise ValueError(f"Unsupported file_format '{file_format}'")
    if fmt != "auto":
        return fmt
    lower_name = filename.lower()
    if lower_name.endswith(".jsonl"):
        return "jsonl"
    if lower_name.endswith(".json"):
        return "json"
    if lower_name.endswith(".csv"):
        return "csv"
    if lower_name.endswith(".txt"):
        return "txt"
    if lower_name.endswith(AUDIO_EXTENSIONS):
        return "audio_files"
    raise ValueError(f"Cannot infer file format from '{filename}'")


def _build_audio_manifest_json(stem: str, audio_uri: str) -> str:
    return json.dumps(
        {
            "external_ref": stem,
            "audio_url": audio_uri,
            "pre_transcript": "",
            "language": "as",
        },
        ensure_ascii=False,
    )


def parse_records_from_text(
    filename: str,
    text_data: str,
    default_overlap: int,
    *,
    file_format: str = "auto",
    scrub_pii: bool = True,
    deduplicate: bool = True,
) -> tuple[list[dict[str, Any]], int]:
    fmt = _resolve_format(filename, file_format)
    if fmt == "audio_files":
        parsed_audio = json.loads(text_data)
        raw_records = [parsed_audio] if isinstance(parsed_audio, dict) else parsed_audio
    elif fmt == "jsonl":
        raw_records = [
            json.loads(line)
            for line in text_data.splitlines()
            if line.strip()
        ]
    elif fmt == "json":
        parsed = json.loads(text_data)
        if isinstance(parsed, list):
            raw_records = parsed
        elif isinstance(parsed, dict) and isinstance(parsed.get("tasks"), list):
            raw_records = parsed["tasks"]
        else:
            raise ValueError("JSON file must be a list of task objects or {'tasks': [...]}")
    elif fmt == "csv":
        raw_records = list(csv.DictReader(io.StringIO(text_data)))
    elif fmt == "txt":
        raw_records = [
            {"external_ref": f"line_{idx}", "text": line.strip()}
            for idx, line in enumerate(text_data.splitlines(), start=1)
            if line.strip()
        ]
    else:
        raise ValueError(f"Unsupported file format '{fmt}' for '{filename}'")

    if not isinstance(raw_records, list):
        raise ValueError(f"Parsed records for '{filename}' must be a list")

    seen_hashes: set[str] = set()
    skipped_duplicates = 0
    items: list[dict[str, Any]] = []

    for idx, rec in enumerate(raw_records, start=1):
        if not isinstance(rec, dict):
            continue
        ext_ref = str(
            rec.get("external_ref") or rec.get("external_id") or rec.get("id") or f"row_{idx}"
        ).strip()

        raw_golden = rec.get("is_golden", False)
        is_golden = (
            raw_golden.strip().lower() in {"1", "true", "yes"}
            if isinstance(raw_golden, str)
            else bool(raw_golden)
        )
        expected_label = rec.get("expected_label") or rec.get("golden_label")

        base_payload = (
            dict(rec["payload"])
            if isinstance(rec.get("payload"), dict)
            else {k: v for k, v in rec.items() if k not in SKIP_PAYLOAD_KEYS and v != ""}
        )
        payload = _scrub_value(base_payload) if scrub_pii else base_payload

        if deduplicate:
            c_hash = compute_content_hash(payload)
            if c_hash in seen_hashes:
                skipped_duplicates += 1
                continue
            seen_hashes.add(c_hash)

        req_overlap_raw = rec.get("required_overlap")
        req_overlap = (
            int(req_overlap_raw) if req_overlap_raw not in (None, "") else default_overlap
        )

        items.append(
            {
                "external_ref": ext_ref,
                "payload": payload,
                "is_golden": is_golden,
                "expected_label": str(expected_label).strip() if expected_label else None,
                "required_overlap": max(1, req_overlap),
            }
        )

    return items, skipped_duplicates


def fetch_source_files(
    provider: str,
    source_uri: str,
    file_format: str = "auto",
) -> list[dict[str, str]]:
    """
    Returns a list of dicts:
      {"object_key": ..., "version_tag": ..., "filename": ..., "content": ...}
    """
    clean_provider = provider.strip().lower()
    uri = source_uri.strip()
    fmt = (file_format or "auto").strip().lower()
    if fmt not in ALLOWED_FORMATS:
        raise ValueError(f"Unsupported file_format '{file_format}'")

    allowed_exts = (
        AUDIO_EXTENSIONS
        if fmt == "audio_files"
        else (SUPPORTED_EXTENSIONS + AUDIO_EXTENSIONS if fmt == "auto" else (f".{fmt}",))
    )

    if clean_provider == "s3":
        bucket, prefix = _parse_s3_uri(uri)
        client = _get_s3_client()
        paginator = client.get_paginator("list_objects_v2")
        discovered: list[dict[str, str]] = []

        for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
            for obj in page.get("Contents", []):
                key = str(obj["Key"])
                if key.endswith("/") or not key.lower().endswith(allowed_exts):
                    continue
                etag = str(obj.get("ETag", "")).strip('"')
                last_mod = obj["LastModified"].isoformat() if obj.get("LastModified") else ""
                version_tag = f"{etag}:{last_mod}"
                key_path = Path(key)
                if key.lower().endswith(AUDIO_EXTENSIONS):
                    content = _build_audio_manifest_json(key_path.stem, f"s3://{bucket}/{key}")
                else:
                    resp = client.get_object(Bucket=bucket, Key=key)
                    raw_bytes = resp["Body"].read()
                    if len(raw_bytes) > MAX_REMOTE_BYTES:
                        raise ValueError(
                            f"S3 object '{key}' exceeds max allowed size ({MAX_REMOTE_BYTES} bytes)"
                        )
                    content = raw_bytes.decode("utf-8-sig")
                discovered.append(
                    {
                        "object_key": key,
                        "version_tag": version_tag,
                        "filename": key_path.name,
                        "content": content,
                    }
                )
        return discovered

    if clean_provider in ("google_drive", "url"):
        parsed_uri = urlparse(uri)
        if parsed_uri.scheme not in ("http", "https"):
            raise ValueError("Source URL must use http or https")

        target_url = _normalize_google_drive_url(uri) if clean_provider == "google_drive" else uri
        if clean_provider == "google_drive" and "/folders/" in uri:
            raise ValueError(
                "Google Drive folder links are not supported directly. Share a single file link (/file/d/...) or a .jsonl/.csv manifest."
            )

        parsed_path = Path(urlparse(target_url).path)
        is_direct_audio = fmt == "audio_files" or parsed_path.suffix.lower() in AUDIO_EXTENSIONS

        if is_direct_audio:
            qs_id = parse_qs(urlparse(target_url).query).get("id", [None])[0]
            stem = qs_id or parsed_path.stem or "audio_clip"
            content = _build_audio_manifest_json(stem, target_url)
            return [
                {
                    "object_key": target_url,
                    "version_tag": hashlib.sha256(target_url.encode("utf-8")).hexdigest()[:16],
                    "filename": f"{stem}.wav",
                    "content": content,
                }
            ]

        with httpx.Client(timeout=30.0, follow_redirects=True) as http:
            with http.stream("GET", target_url) as resp:
                resp.raise_for_status()
                chunks: list[bytes] = []
                total_read = 0
                for chunk in resp.iter_bytes():
                    total_read += len(chunk)
                    if total_read > MAX_REMOTE_BYTES:
                        raise ValueError(
                            f"Remote source exceeds max allowed size ({MAX_REMOTE_BYTES} bytes)"
                        )
                    chunks.append(chunk)
                content = b"".join(chunks).decode("utf-8-sig")
                headers = resp.headers

        stripped_head = content.lstrip().lower()
        if stripped_head.startswith("<!doctype html") or stripped_head.startswith("<html"):
            raise ValueError(
                "Remote URL returned an HTML page instead of a dataset file (check sharing/auth permissions)."
            )

        cd = headers.get("content-disposition", "")
        fname_match = re.search(r'filename="?([^";]+)"?', cd)
        default_ext = ".jsonl" if fmt == "auto" else f".{fmt}"
        filename = (
            fname_match.group(1)
            if fname_match
            else (
                parsed_path.name
                if parsed_path.suffix.lower() in SUPPORTED_EXTENSIONS
                else f"dataset{default_ext}"
            )
        )
        version_tag = (
            headers.get("etag")
            or headers.get("last-modified")
            or hashlib.sha256(content.encode("utf-8")).hexdigest()[:16]
        )
        return [
            {
                "object_key": target_url,
                "version_tag": str(version_tag).strip('"'),
                "filename": filename,
                "content": content,
            }
        ]

    if clean_provider == "local_folder":
        folder = Path(uri)
        if not folder.exists() or not folder.is_dir():
            raise ValueError(f"Local folder does not exist: {folder}")

        discovered_local: list[dict[str, str]] = []
        for entry in sorted(folder.rglob("*")):
            if not entry.is_file() or entry.suffix.lower() not in allowed_exts:
                continue
            stat = entry.stat()
            version_tag = f"{stat.st_size}:{stat.st_mtime_ns}"
            if entry.suffix.lower() in AUDIO_EXTENSIONS:
                content = _build_audio_manifest_json(entry.stem, str(entry.resolve()))
            else:
                if stat.st_size > MAX_REMOTE_BYTES:
                    continue
                content = entry.read_text(encoding="utf-8-sig")
            discovered_local.append(
                {
                    "object_key": str(entry.resolve()),
                    "version_tag": version_tag,
                    "filename": entry.name,
                    "content": content,
                }
            )
        return discovered_local

    raise ValueError(f"Unsupported provider: {provider}")