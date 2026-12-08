import json
import os
from pathlib import Path
import urllib.error
import urllib.request


def load_admin_key() -> str:
    env_key = os.getenv("ADMIN_API_KEY", "").strip()
    if env_key:
        return env_key

    env_path = Path(".env")
    if env_path.exists():
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            if key.strip() == "ADMIN_API_KEY":
                return val.strip().strip('"').strip("'")
    return ""


def api_request(base_url: str, api_key: str, method: str, path: str, body: dict | None = None) -> dict:
    headers = {"X-Admin-Key": api_key}
    payload = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        payload = json.dumps(body).encode("utf-8")

    req = urllib.request.Request(
        url=f"{base_url.rstrip('/')}{path}",
        data=payload,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return {
                "status": resp.status,
                "data": json.loads(resp.read().decode("utf-8")),
            }
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        return {
            "status": exc.code,
            "error": err_body,
        }


def main() -> None:
    base_url = os.getenv("API_BASE_URL", "http://127.0.0.1:8000")
    api_key = load_admin_key()

    if not api_key:
        print("ERROR: ADMIN_API_KEY not found in environment or .env")
        raise SystemExit(1)

    for label, method, path in [
        ("PROJECTS", "GET", "/projects"),
        ("ARGILLA_WORKSPACES", "GET", "/argilla/workspaces"),
        ("PAYOUT_BATCHES_P3", "GET", "/payouts/batches?project_id=3"),
    ]:
        result = api_request(base_url, api_key, method, path)
        print(f"=== {label} ({method} {path}) ===")
        print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()