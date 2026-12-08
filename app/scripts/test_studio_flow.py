from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

from app.repository import Repository, verify_password

BASE_URL = os.getenv("API_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
DB_PATH = os.getenv("DB_PATH", "data/operations.db")


def api_request(
    method: str,
    path: str,
    body: dict | None = None,
    token: str | None = None,
) -> tuple[int, dict]:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        f"{BASE_URL}{path}",
        data=data,
        headers=headers,
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8")
        try:
            parsed = json.loads(raw) if raw else {"raw": ""}
        except json.JSONDecodeError:
            parsed = {"raw": raw}
        return exc.code, parsed


def ensure_seed_users(repo: Repository) -> tuple[dict, dict]:
    owner = repo.get_user_by_username("owner_test")
    if not owner:
        owner = repo.create_user(
            username="owner_test",
            full_name="Platform Owner",
            role="owner",
            password="OwnerPass@123",
            must_change_password=False,
        )

    annotator = repo.get_user_by_username("ann_ritu")
    if not annotator:
        annotator = repo.create_user(
            username="ann_ritu",
            full_name="Ritu Das",
            role="annotator",
            password="TempPass@123",
            must_change_password=True,
            upi_id="ritudas@okaxis",
        )

    return owner, annotator


def main() -> int:
    repo = Repository(db_path=DB_PATH)
    _, annotator = ensure_seed_users(repo)

    # 1. Owner login
    status, owner_login = api_request(
        "POST",
        "/auth/login",
        {"username": "owner_test", "password": "OwnerPass@123"},
    )
    print("1. Owner login:", status, owner_login.get("user", {}).get("username"))
    if status != 200 or "access_token" not in owner_login:
        print("   Error:", owner_login)
        return 1
    owner_token = owner_login["access_token"]

    # 2. Create project
    status, proj_res = api_request(
        "POST",
        "/projects",
        {
            "name": "Assam Intent Pilot",
            "client_name": "Indic AI Client",
            "task_type": "classification",
            "guidelines_md": "Pick Positive, Neutral, or Negative.",
            "labels": ["Positive", "Neutral", "Negative"],
            "rate_per_task_inr": 5.0,
            "overlap_count": 1,
        },
        token=owner_token,
    )
    print("2. Create project:", status, proj_res.get("project", {}).get("id"))
    if status != 200:
        print("   Error:", proj_res)
        return 1
    project_id = proj_res["project"]["id"]

    # 3. Assign annotator
    status, assign_res = api_request(
        "POST",
        f"/projects/{project_id}/assignments",
        {"user_ids": [annotator["id"]]},
        token=owner_token,
    )
    print("3. Assign annotator:", status, assign_res)
    if status != 200:
        return 1

    # 4. Import sample task
    status, imp_res = api_request(
        "POST",
        f"/projects/{project_id}/tasks/import",
        {
            "tasks": [
                {"external_ref": "row_1", "text": "মই আজি বৰ সুখী আছোঁ"},
            ]
        },
        token=owner_token,
    )
    print("4. Import tasks:", status, imp_res)
    if status != 200:
        return 1

    # 5. Annotator login
    status, ann_login = api_request(
        "POST",
        "/auth/login",
        {"username": "ann_ritu", "password": "TempPass@123"},
    )
    print(
        "5. Annotator login:",
        status,
        "must_change_password=",
        ann_login.get("user", {}).get("must_change_password"),
    )
    if status != 200 or "access_token" not in ann_login:
        print("   Error:", ann_login)
        return 1
    ann_token = ann_login["access_token"]

    # 6. Claim next task
    status, next_res = api_request(
        "POST",
        "/worker/tasks/next",
        {"project_id": project_id},
        token=ann_token,
    )
    task = next_res.get("task")
    print("6. Claimed task:", status, task)
    if status != 200 or not task:
        return 1

    # 7. Submit label
    status, sub_res = api_request(
        "POST",
        f"/worker/tasks/{task['id']}/submit",
        {
            "human_label": "Positive",
            "notes": "Clear positive sentiment",
            "time_spent_sec": 12,
        },
        token=ann_token,
    )
    print("7. Submit task:", status, sub_res)
    if status != 200:
        return 1

    # 8. Fetch worker dashboard
    status, dash_res = api_request("GET", "/worker/dashboard", token=ann_token)
    print("8. Worker dashboard metrics:", status, dash_res.get("metrics"))
    if status != 200:
        return 1

    print("\nALL CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())