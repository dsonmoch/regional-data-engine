from __future__ import annotations

import asyncio
import base64
from collections import Counter
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import time
from typing import Any

import argilla as rg
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, Response
from pydantic import BaseModel, Field, field_validator
import yaml

load_dotenv()

from app.argilla_bridge import fetch_submitted_responses, get_argilla_client
from app.db import get_conn, init_db
from app.ops import backup_sqlite_db
from app.qa import compute_cohens_kappa, resolve_task_consensus
from app.repository import AnnotationRepository

ADMIN_API_KEY = os.getenv("ADMIN_API_KEY", "").strip()
ADMIN_UI_USER = os.getenv("ADMIN_UI_USER", "admin")
ADMIN_UI_PASS = os.getenv("ADMIN_UI_PASS", "")
AUTH_SECRET = (
    os.getenv("AUTH_SECRET_KEY")
    or os.getenv("ADMIN_API_KEY")
    or "dev-secret-change-me"
).strip()
TOKEN_TTL_SECONDS = int(os.getenv("TOKEN_TTL_SECONDS", str(60 * 60 * 12)))  # 12 hours

repo = AnnotationRepository(db_path=os.getenv("DB_PATH", "data/operations.db"))
CONFIG_DIR = Path(os.getenv("CONFIG_DIR", "configs"))

DEFAULT_PII_PATTERNS: list[dict[str, str]] = [
    {"pattern": r"(?:\+91[\-\s]?|0)?[6-9]\d{9}\b", "replacement": "[PHONE]"},
    {"pattern": r"\b\d{4}[\s\-]?\d{4}[\s\-]?\d{4}\b", "replacement": "[AADHAAR]"},
    {"pattern": r"\b[a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9]{2,}\b", "replacement": "[UPI_OR_EMAIL]"},
]


class LoginRequest(BaseModel):
    username: str
    password: str


class CreatePanelUserRequest(BaseModel):
    username: str = Field(..., min_length=2)
    full_name: str = Field(..., min_length=1)
    role: str = Field(default="admin")
    password: str = Field(..., min_length=8)
    permissions: dict[str, bool] | None = None


class UpdateUserPermissionsRequest(BaseModel):
    permissions: dict[str, bool]


class ArgillaAnnotatorProvisionRequest(BaseModel):
    username: str = Field(..., min_length=2)
    password: str = Field(..., min_length=8)
    full_name: str = Field(..., min_length=1)
    upi_id: str = Field(..., min_length=3)
    workspace_name: str | None = Field(default="assam_intent_p3")
    role: str = Field(default="annotator")
    active: bool = True
    nda_signed: bool = False
    kyc_verified: bool = False


class BulkAssignWorkspacesRequest(BaseModel):
    usernames: list[str] = Field(..., min_length=1)
    workspace_names: list[str] = Field(..., min_length=1)


class ProjectConfig(BaseModel):
    project_id: int
    project_name: str
    client_name: str
    payout_per_task_inr: float
    min_golden_accuracy_pct: float = 85.0
    labels: list[str] | None = None
    pii_patterns: list[dict[str, str]] = Field(default_factory=list)


class ArgillaSyncRequest(BaseModel):
    project_id: int
    dataset_name: str = Field(..., min_length=1)
    workspace: str = Field(default="assam_intent_p3", min_length=1)


class AnnotatorCreateRequest(BaseModel):
    argilla_user_id: str = Field(..., min_length=1)
    username: str = Field(..., min_length=1)
    full_name: str = Field(..., min_length=1)
    upi_id: str = Field(..., min_length=3)
    active: bool = True
    nda_signed: bool = False
    kyc_verified: bool = False


class ProjectCreateRequest(BaseModel):
    name: str = Field(..., min_length=1)
    client_name: str = Field(..., min_length=1)
    task_type: str = Field(default="classification", min_length=1)
    rate_per_task_inr: float = Field(..., gt=0)
    min_golden_accuracy: float = Field(default=0.85, ge=0.0, le=1.0)
    overlap_count: int = Field(default=2, ge=1, le=10)
    labels: list[str] | None = None


class WorkspaceCreateRequest(BaseModel):
    name: str = Field(..., min_length=1)


class AssignWorkspaceRequest(BaseModel):
    username: str = Field(..., min_length=1)
    workspace_name: str = Field(..., min_length=1)


class AdjudicateTaskRequest(BaseModel):
    project_id: int
    task_id: int
    final_label: str = Field(..., min_length=1)

    @field_validator("final_label")
    @classmethod
    def strip_label(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("final_label cannot be empty")
        return trimmed


class PayoutSettleRequest(BaseModel):
    project_id: int
    argilla_user_id: str = Field(..., min_length=1)
    payment_ref: str = Field(..., min_length=1)
    tds_rate_pct: float = Field(default=0.0, ge=0.0, le=100.0)


class DeliverableRecord(BaseModel):
    task_id: int
    text: str = Field(..., min_length=1)
    label: str = Field(..., min_length=1)
    submitted_at: str

    @field_validator("text", "label")
    @classmethod
    def strip_non_empty(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Field cannot be empty or whitespace")
        return trimmed


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(val: str) -> bytes:
    padded = val + "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(padded.encode("ascii"))


def create_session_token(username: str, role: str) -> str:
    payload = {
        "sub": username,
        "role": role,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(AUTH_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def decode_session_token(token: str) -> dict[str, Any]:
    try:
        b64, sig = token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Malformed session token") from exc

    expected_sig = hmac.new(
        AUTH_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        raise HTTPException(status_code=401, detail="Invalid session signature")

    try:
        payload = json.loads(_b64url_decode(b64).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid session token payload") from exc

    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="Session expired, please log in again")
    return payload


def get_current_user(
    authorization: str | None = Header(default=None),
    x_admin_key: str | None = Header(default=None, alias="X-Admin-Key"),
) -> dict[str, Any]:
    if authorization:
        parts = authorization.strip().split(" ", 1)
        if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
            payload = decode_session_token(parts[1].strip())
            username = str(payload.get("sub") or "").strip()
            if not username:
                raise HTTPException(status_code=401, detail="Invalid session token subject")
            user = repo.get_panel_user(username)
            if not user or not user.get("active"):
                raise HTTPException(status_code=401, detail="User account disabled or missing")
            return {
                "username": user["username"],
                "full_name": user["full_name"],
                "role": user["role"],
                "permissions": user["permissions"],
            }

    env_key = os.getenv("ADMIN_API_KEY", "").strip()
    if env_key and x_admin_key and hmac.compare_digest(x_admin_key.strip(), env_key):
        return {
            "username": "api_owner",
            "full_name": "API Owner",
            "role": "owner",
            "permissions": dict(repo.OWNER_PERMISSIONS),
        }

    raise HTTPException(status_code=401, detail="Authentication required")


def require_owner(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user["role"] != "owner":
        raise HTTPException(status_code=403, detail="Owner role required for this action")
    return user


def require_permission(permission_key: str):
    def _dependency(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user["role"] == "owner":
            return user
        if not (user.get("permissions") or {}).get(permission_key, False):
            raise HTTPException(
                status_code=403,
                detail=f"Permission '{permission_key}' is required for this action",
            )
        return user

    return _dependency


def verify_admin_key(
    x_admin_key: str | None = Header(default=None, alias="X-Admin-Key"),
    authorization: str | None = Header(default=None),
) -> None:
    if not ADMIN_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ADMIN_API_KEY is not configured",
        )
    token = x_admin_key
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    if not token or not hmac.compare_digest(token, ADMIN_API_KEY):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing admin credentials",
        )


def load_project_config(project_id: int) -> ProjectConfig:
    if not CONFIG_DIR.exists():
        raise HTTPException(status_code=404, detail=f"Config directory '{CONFIG_DIR}' not found")

    for cfg_file in sorted(CONFIG_DIR.glob("*.yaml")):
        raw = yaml.safe_load(cfg_file.read_text(encoding="utf-8"))
        if isinstance(raw, dict) and raw.get("project_id") is not None:
            try:
                cfg_pid = int(raw["project_id"])
            except (TypeError, ValueError):
                continue
            if cfg_pid == project_id:
                return ProjectConfig(**raw)

    raise HTTPException(status_code=404, detail=f"No YAML config found for project_id={project_id}")


def _ensure_projects_table(conn: Any) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            client_name TEXT NOT NULL,
            task_type TEXT NOT NULL DEFAULT 'classification',
            rate_per_task_inr REAL NOT NULL DEFAULT 4.5,
            min_golden_accuracy REAL NOT NULL DEFAULT 0.85,
            overlap_count INTEGER NOT NULL DEFAULT 2,
            created_at TEXT NOT NULL
        )
        """
    )


def _scan_unredacted_pii(text: str, patterns: list[dict[str, str]]) -> list[str]:
    active_patterns = patterns or DEFAULT_PII_PATTERNS
    hits: list[str] = []
    for idx, rule in enumerate(active_patterns):
        pat = rule.get("pattern")
        if pat and re.search(pat, text):
            hits.append(rule.get("name") or f"pattern_{idx}")
    return hits


def _validate_and_prepare_export(
    records: list[dict[str, Any]],
    cfg: ProjectConfig,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    allowed_labels = set(cfg.labels) if cfg.labels else None
    validated_rows: list[dict[str, Any]] = []
    label_counts: Counter[str] = Counter()
    errors: list[dict[str, Any]] = []

    for row in records:
        try:
            item = DeliverableRecord(**row)
            if allowed_labels is not None and item.label not in allowed_labels:
                raise ValueError(f"Label '{item.label}' not in allowed project labels")
            pii_hits = _scan_unredacted_pii(item.text, cfg.pii_patterns)
            if pii_hits:
                raise ValueError(f"Potential unredacted PII matched: {', '.join(pii_hits)}")
            payload = item.model_dump()
            validated_rows.append(payload)
            label_counts[item.label] += 1
        except Exception as exc:
            errors.append({"task_id": row.get("task_id"), "reason": str(exc)})

    if errors:
        raise HTTPException(
            status_code=422,
            detail={"message": "Export failed pre-export validation", "errors": errors[:25]},
        )

    return validated_rows, dict(label_counts)


async def _background_maintenance_loop():
    tick = 0
    while True:
        await asyncio.sleep(300)
        tick += 1
        try:
            resolve_task_consensus(project_id=3)
            if tick % 288 == 0:
                backup_sqlite_db()
        except Exception as exc:
            print(f"[maintenance-loop] warning: {exc}")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    task = asyncio.create_task(_background_maintenance_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(
    title="Regional Data Factory — QA & Payout Engine",
    version="0.2.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/auth/login")
def login_panel_user(req: LoginRequest) -> dict[str, Any]:
    user = repo.get_panel_user(req.username.strip())
    if not user or not user["active"] or not repo.verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username or password")

    token = create_session_token(user["username"], user["role"])
    repo.log_audit(event_type="panel_login", actor=user["username"], details={"role": user["role"]})
    return {
        "access_token": token,
        "user": {
            "username": user["username"],
            "full_name": user["full_name"],
            "role": user["role"],
            "permissions": user["permissions"],
        },
    }


@app.get("/auth/me")
def get_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": user}


@app.get("/auth/users", dependencies=[Depends(require_owner)])
def list_users() -> dict[str, Any]:
    return {"users": repo.list_panel_users()}


@app.post("/auth/users")
def create_user(
    req: CreatePanelUserRequest, owner: dict[str, Any] = Depends(require_owner)
) -> dict[str, Any]:
    try:
        created = repo.create_panel_user(
            req.username, req.full_name, req.role, req.password, req.permissions
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=409, detail=f"User '{req.username}' already exists") from exc

    repo.log_audit(
        event_type="panel_user_created",
        actor=owner["username"],
        details={"username": created["username"], "role": created["role"]},
    )
    return {"status": "created", "user": created}


@app.put("/auth/users/{username}/permissions")
def update_user_permissions(
    username: str,
    req: UpdateUserPermissionsRequest,
    owner: dict[str, Any] = Depends(require_owner),
) -> dict[str, Any]:
    updated = repo.update_panel_user_permissions(username, req.permissions)
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    updated.pop("password_hash", None)
    repo.log_audit(
        event_type="panel_permissions_updated",
        actor=owner["username"],
        details={"target_user": username, "permissions": updated["permissions"]},
    )
    return {"status": "updated", "user": updated}


@app.patch("/auth/users/{username}/toggle")
def toggle_user_status(
    username: str, owner: dict[str, Any] = Depends(require_owner)
) -> dict[str, Any]:
    if username == owner["username"]:
        raise HTTPException(status_code=400, detail="Cannot disable your own owner account")
    target = repo.get_panel_user(username)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    new_state = not bool(target["active"])
    repo.set_panel_user_active(username, new_state)
    repo.log_audit(
        event_type="panel_user_toggled",
        actor=owner["username"],
        details={"username": username, "active": new_state},
    )
    return {"status": "updated", "username": username, "active": new_state}


@app.get("/projects")
def list_projects(_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    with get_conn() as conn:
        _ensure_projects_table(conn)
        rows = conn.execute(
            """
            SELECT id, name, client_name, task_type, rate_per_task_inr,
                   min_golden_accuracy, overlap_count, created_at
            FROM projects
            ORDER BY id DESC
            """
        ).fetchall()
        return {"projects": [dict(r) for r in rows]}


@app.post("/projects")
def create_project(
    req: ProjectCreateRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    created_at = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        _ensure_projects_table(conn)
        cur = conn.execute(
            """
            INSERT INTO projects (
                name, client_name, task_type, rate_per_task_inr,
                min_golden_accuracy, overlap_count, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                req.name.strip(),
                req.client_name.strip(),
                req.task_type.strip(),
                req.rate_per_task_inr,
                req.min_golden_accuracy,
                req.overlap_count,
                created_at,
            ),
        )
        project_id = int(cur.lastrowid)

    repo.log_audit(
        event_type="project_created",
        actor=user["username"],
        details={"project_id": project_id, "name": req.name.strip()},
    )
    return {
        "status": "created",
        "project_id": project_id,
        "name": req.name.strip(),
        "rate_per_task_inr": req.rate_per_task_inr,
        "overlap_count": req.overlap_count,
    }


@app.get("/qa/kappa")
def get_qa_kappa(
    project_id: int, _user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    cfg = load_project_config(project_id)
    resolve_task_consensus(project_id, rate_inr=cfg.payout_per_task_inr)
    return {"project_id": project_id, **compute_cohens_kappa(project_id)}


@app.get("/qa/adjudication")
def get_adjudication_queue(
    project_id: int, _user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    load_project_config(project_id)
    return {
        "project_id": project_id,
        "tasks": repo.list_adjudication_tasks(project_id=project_id),
    }


@app.post("/qa/adjudicate")
def post_adjudicate_task(
    req: AdjudicateTaskRequest,
    user: dict[str, Any] = Depends(require_permission("adjudicate_qa")),
) -> dict[str, Any]:
    cfg = load_project_config(req.project_id)
    if cfg.labels and req.final_label not in cfg.labels:
        raise HTTPException(
            status_code=422,
            detail=f"Label '{req.final_label}' not in allowed project labels",
        )
    try:
        result = repo.adjudicate_task(
            project_id=req.project_id,
            task_id=req.task_id,
            final_label=req.final_label,
            rate_inr=cfg.payout_per_task_inr,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    repo.log_audit(
        event_type="task_adjudicated",
        actor=user["username"],
        details={
            "project_id": req.project_id,
            "task_id": req.task_id,
            "final_label": req.final_label,
        },
    )
    return result


@app.get("/stats")
def annotator_stats(
    project_id: int | None = None,
    _user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    stats = repo.get_annotator_stats(project_id=project_id)
    if project_id is not None:
        cfg = load_project_config(project_id)
        for row in stats:
            acc = row.get("golden_accuracy_pct")
            row["meets_qa_threshold"] = (
                True if acc is None else float(acc) >= cfg.min_golden_accuracy_pct
            )
    return {"annotators": stats}


@app.get("/annotators")
def get_annotators(_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"annotators": repo.list_annotators()}


@app.post("/annotators")
def create_or_update_annotator(
    req: AnnotatorCreateRequest,
    user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    annotator = repo.upsert_annotator(
        argilla_user_id=req.argilla_user_id,
        username=req.username,
        full_name=req.full_name,
        upi_id=req.upi_id,
        active=req.active,
        nda_signed=req.nda_signed,
        kyc_verified=req.kyc_verified,
    )
    repo.log_audit(
        event_type="annotator_upserted",
        actor=user["username"],
        details={"username": req.username, "argilla_user_id": req.argilla_user_id},
    )
    return {"status": "ok", "annotator": annotator}


@app.get("/argilla/workspaces")
def list_argilla_workspaces(_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    client = get_argilla_client()
    workspaces = [ws.name for ws in client.workspaces]
    users = [
        {
            "id": str(u.id),
            "username": u.username,
            "role": str(u.role),
            "workspaces": [ws.name for ws in (getattr(u, "workspaces", None) or [])],
        }
        for u in client.users
    ]
    return {"workspaces": workspaces, "users": users}


@app.post("/argilla/workspaces")
def create_argilla_workspace(
    req: WorkspaceCreateRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    client = get_argilla_client()
    ws_name = req.name.strip()
    existing = next((ws for ws in client.workspaces if ws.name == ws_name), None)
    if not existing:
        client.workspaces.add(rg.Workspace(name=ws_name, client=client))
    repo.log_audit(
        event_type="argilla_workspace_ensured",
        actor=user["username"],
        details={"workspace": ws_name},
    )
    return {"status": "ready", "workspace": ws_name}


@app.post("/argilla/users")
def provision_argilla_annotator(
    req: ArgillaAnnotatorProvisionRequest,
    user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    client = get_argilla_client()
    username = req.username.strip()
    full_name = req.full_name.strip()
    parts = full_name.split(maxsplit=1)
    first_name = parts[0]
    last_name = parts[1] if len(parts) > 1 else ""

    existing_user = client.users(username=username)
    created_in_argilla = False
    if existing_user is None:
        try:
            existing_user = rg.User(
                username=username,
                password=req.password,
                first_name=first_name,
                last_name=last_name,
                role=req.role,
                client=client,
            ).create()
            created_in_argilla = True
        except Exception as exc:
            raise HTTPException(
                status_code=502, detail=f"Failed to create Argilla user: {exc}"
            ) from exc

    argilla_user_id = str(existing_user.id)

    assigned_workspace = None
    ws_name = (req.workspace_name or "").strip()
    if ws_name:
        ws = next((w for w in client.workspaces if w.name == ws_name), None)
        if ws is None:
            raise HTTPException(status_code=404, detail=f"Workspace '{ws_name}' not found")
        existing_user.add_to_workspace(ws)
        assigned_workspace = ws_name

    annotator = repo.upsert_annotator(
        argilla_user_id=argilla_user_id,
        username=username,
        full_name=full_name,
        upi_id=req.upi_id.strip(),
        active=req.active,
        nda_signed=req.nda_signed,
        kyc_verified=req.kyc_verified,
    )

    repo.log_audit(
        event_type="argilla_annotator_provisioned",
        actor=user["username"],
        details={
            "username": username,
            "argilla_user_id": argilla_user_id,
            "created_in_argilla": created_in_argilla,
            "workspace": assigned_workspace,
        },
    )

    return {
        "status": "provisioned",
        "created_in_argilla": created_in_argilla,
        "argilla_user_id": argilla_user_id,
        "workspace": assigned_workspace,
        "annotator": annotator,
    }


@app.post("/argilla/users/assign-workspace")
def assign_argilla_workspace(
    req: AssignWorkspaceRequest,
    user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    client = get_argilla_client()
    target_user = client.users(username=req.username.strip())
    if not target_user:
        raise HTTPException(status_code=404, detail=f"Argilla user '{req.username}' not found")
    ws = next((w for w in client.workspaces if w.name == req.workspace_name.strip()), None)
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace '{req.workspace_name}' not found")
    target_user.add_to_workspace(ws)
    repo.log_audit(
        event_type="argilla_workspace_assigned",
        actor=user["username"],
        details={"username": req.username.strip(), "workspace": req.workspace_name.strip()},
    )
    return {
        "status": "assigned",
        "username": req.username.strip(),
        "workspace": req.workspace_name.strip(),
    }


@app.post("/argilla/users/assign-workspaces")
def bulk_assign_argilla_workspaces(
    req: BulkAssignWorkspacesRequest,
    user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    client = get_argilla_client()
    clean_users = [u.strip() for u in req.usernames if u.strip()]
    clean_ws_names = [w.strip() for w in req.workspace_names if w.strip()]

    ws_map = {w.name: w for w in client.workspaces}
    missing_ws = [w for w in clean_ws_names if w not in ws_map]
    if missing_ws:
        raise HTTPException(
            status_code=404, detail=f"Workspaces not found: {', '.join(missing_ws)}"
        )

    assignments: list[dict[str, str]] = []
    for uname in clean_users:
        target_user = client.users(username=uname)
        if target_user is None:
            raise HTTPException(status_code=404, detail=f"Argilla user '{uname}' not found")
        for wname in clean_ws_names:
            target_user.add_to_workspace(ws_map[wname])
            assignments.append({"username": uname, "workspace": wname})

    repo.log_audit(
        event_type="argilla_bulk_workspaces_assigned",
        actor=user["username"],
        details={
            "usernames": clean_users,
            "workspaces": clean_ws_names,
            "total_assignments": len(assignments),
        },
    )
    return {
        "status": "assigned",
        "count": len(assignments),
        "assignments": assignments,
    }


@app.post("/sync/argilla")
def sync_argilla(
    req: ArgillaSyncRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    cfg = load_project_config(req.project_id)

    try:
        client = get_argilla_client()
        dataset = client.datasets(name=req.dataset_name, workspace=req.workspace)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to connect to Argilla: {exc}") from exc

    if dataset is None:
        raise HTTPException(
            status_code=404,
            detail=f"Argilla dataset '{req.dataset_name}' not found in workspace '{req.workspace}'",
        )

    try:
        responses = fetch_submitted_responses(dataset)
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Failed to fetch responses from Argilla: {exc}"
        ) from exc

    synced_records: list[dict[str, Any]] = []
    for item in responses:
        record = repo.upsert_annotation(
            project_id=req.project_id,
            task_id=int(item["task_id"]),
            annotator_email=str(item["annotator_email"]),
            clean_text=str(item.get("clean_text", "")),
            human_label=str(item["human_label"]),
            is_golden=bool(item.get("is_golden", False)),
            expected_label=item.get("expected_label"),
            rate_inr=cfg.payout_per_task_inr,
        )
        synced_records.append(record)

    repo.log_audit(
        event_type="argilla_synced",
        actor=user["username"],
        details={
            "project_id": req.project_id,
            "workspace": req.workspace,
            "dataset_name": req.dataset_name,
            "synced_count": len(synced_records),
        },
    )

    return {
        "status": "synced",
        "project_id": req.project_id,
        "workspace": req.workspace,
        "dataset_name": req.dataset_name,
        "synced_count": len(synced_records),
        "records": synced_records,
    }


@app.get("/payouts/unpaid")
def get_unpaid_payouts(
    project_id: int | None = None,
    _user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    if project_id is not None:
        load_project_config(project_id)
    return {"unpaid_payouts": repo.get_unpaid_payouts(project_id=project_id)}


@app.post("/payouts/settle")
def settle_payout(
    req: PayoutSettleRequest,
    user: dict[str, Any] = Depends(require_permission("settle_payouts")),
) -> dict[str, Any]:
    cfg = load_project_config(req.project_id)
    result = repo.settle_payout(
        project_id=req.project_id,
        argilla_user_id=req.argilla_user_id,
        payment_ref=req.payment_ref,
        tds_rate_pct=req.tds_rate_pct,
        min_golden_accuracy_pct=cfg.min_golden_accuracy_pct,
    )
    repo.log_audit(
        event_type="payout_settled",
        actor=user["username"],
        details={
            "project_id": req.project_id,
            "argilla_user_id": req.argilla_user_id,
            "payment_ref": req.payment_ref,
        },
    )
    return result


@app.get("/payouts/batches")
def get_payout_batches(
    project_id: int | None = None,
    _user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return {"batches": repo.list_payout_batches(project_id=project_id)}


@app.post("/export/{project_id}")
def export_client_dataset(
    project_id: int,
    user: dict[str, Any] = Depends(require_permission("export_and_backup")),
) -> dict[str, Any]:
    cfg = load_project_config(project_id)
    raw_records = repo.fetch_deliverable_records(project_id=project_id)
    validated_records, label_distribution = _validate_and_prepare_export(raw_records, cfg)

    export_dir = Path("exports")
    export_dir.mkdir(parents=True, exist_ok=True)
    base_name = cfg.project_name.lower()
    output_path = export_dir / f"{base_name}_deliverable.jsonl"
    manifest_path = export_dir / f"{base_name}_manifest.json"

    jsonl_lines = [json.dumps(item, ensure_ascii=False) + "\n" for item in validated_records]
    jsonl_bytes = "".join(jsonl_lines).encode("utf-8")
    output_path.write_bytes(jsonl_bytes)

    sha256_digest = hashlib.sha256(jsonl_bytes).hexdigest()
    exported_at = datetime.now(timezone.utc).isoformat()
    manifest = {
        "project_id": project_id,
        "project_name": cfg.project_name,
        "client_name": cfg.client_name,
        "exported_at": exported_at,
        "deliverable_file": output_path.name,
        "exported_count": len(validated_records),
        "label_distribution": label_distribution,
        "sha256": sha256_digest,
    }
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    repo.log_audit(
        event_type="dataset_exported",
        actor=user["username"],
        details={
            "project_id": project_id,
            "exported_count": len(validated_records),
            "file_path": str(output_path),
        },
    )

    return {
        "project_id": project_id,
        "client_name": cfg.client_name,
        "exported_count": len(validated_records),
        "file_path": str(output_path),
        "manifest_path": str(manifest_path),
        "sha256": sha256_digest,
    }


@app.post("/ops/backup")
def trigger_backup(
    user: dict[str, Any] = Depends(require_permission("export_and_backup")),
) -> dict[str, Any]:
    path = backup_sqlite_db()
    repo.log_audit(
        event_type="db_backup_created",
        actor=user["username"],
        details={"backup_path": path},
    )
    return {"status": "ok", "backup_path": path}


@app.get("/ops/audit")
def get_audit_logs(
    limit: int = Query(default=25, ge=1, le=200),
    _user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return {"audit_logs": repo.list_audit_logs(limit=limit)}


@app.get("/ops/status")
def get_servers_status(_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    checked_at = datetime.now(timezone.utc).isoformat()
    services: list[dict[str, Any]] = [
        {
            "id": "fastapi",
            "name": "FastAPI Engine",
            "status": "online",
            "latency_ms": 1,
            "detail": "v0.2.0 operational",
        }
    ]

    t0 = time.perf_counter()
    try:
        with get_conn() as conn:
            conn.execute("SELECT 1").fetchone()
        db_ms = round((time.perf_counter() - t0) * 1000, 1)
        services.append(
            {
                "id": "sqlite",
                "name": "SQLite Store",
                "status": "online",
                "latency_ms": db_ms,
                "detail": os.getenv("DB_PATH", "data/operations.db"),
            }
        )
    except Exception as exc:
        services.append(
            {
                "id": "sqlite",
                "name": "SQLite Store",
                "status": "offline",
                "latency_ms": None,
                "detail": str(exc),
            }
        )

    t1 = time.perf_counter()
    try:
        client = get_argilla_client()
        ws_count = len(list(client.workspaces))
        arg_ms = round((time.perf_counter() - t1) * 1000, 1)
        services.append(
            {
                "id": "argilla",
                "name": "Argilla Server",
                "status": "online",
                "latency_ms": arg_ms,
                "detail": f"{ws_count} workspaces reachable",
            }
        )
    except Exception as exc:
        services.append(
            {
                "id": "argilla",
                "name": "Argilla Server",
                "status": "degraded",
                "latency_ms": None,
                "detail": str(exc),
            }
        )

    overall = (
        "online"
        if all(s["status"] == "online" for s in services)
        else ("offline" if services[1]["status"] == "offline" else "degraded")
    )
    return {
        "overall": overall,
        "checked_at": checked_at,
        "services": services,
    }


@app.get("/ui")
def admin_ui(request: Request):
    if not ADMIN_API_KEY or not ADMIN_UI_PASS:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Admin UI credentials are not configured",
        )
    auth_header = request.headers.get("Authorization", "")
    authorized = False
    if auth_header.lower().startswith("basic "):
        try:
            decoded = base64.b64decode(auth_header[6:].strip()).decode("utf-8")
            username, _, password = decoded.partition(":")
            authorized = hmac.compare_digest(username, ADMIN_UI_USER) and hmac.compare_digest(
                password, ADMIN_UI_PASS
            )
        except Exception:
            authorized = False

    if not authorized:
        return Response(
            status_code=status.HTTP_401_UNAUTHORIZED,
            headers={"WWW-Authenticate": 'Basic realm="Regional Data Engine Admin"'},
        )

    return FileResponse(Path(__file__).resolve().parent / "static" / "admin_ui.html")


@app.get("/ops", response_class=HTMLResponse, dependencies=[Depends(verify_admin_key)])
def ops_dashboard() -> str:
    return """
            <!DOCTYPE html>
            <html lang="en">
            <head>
            <meta charset="UTF-8" />
            <title>Annotator & Payout Ops</title>
            <style>
                body { font-family: system-ui, sans-serif; max-width: 1000px; margin: 2rem auto; padding: 0 1rem; background: #0f172a; color: #e2e8f0; }
                h1, h2 { margin-top: 1.5rem; }
                .row { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
                input, button { padding: 0.5rem 0.75rem; border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; }
                button { background: #2563eb; border-color: #2563eb; cursor: pointer; font-weight: 600; }
                button:hover { background: #1d4ed8; }
                table { width: 100%; border-collapse: collapse; margin-top: 0.5rem; background: #1e293b; }
                th, td { border: 1px solid #334155; padding: 0.5rem 0.65rem; text-align: left; font-size: 0.9rem; }
                th { background: #020617; }
                pre { background: #020617; padding: 0.75rem; border-radius: 6px; overflow-x: auto; font-size: 0.85rem; }
            </style>
            </head>
            <body>
            <h1>Regional Data Factory — Annotator & Payout Ops</h1>

            <h2>1. Register / Update Annotator</h2>
            <div class="row">
                <input id="annUserId" placeholder="Argilla User ID / annotator_email (e.g. user_1 or UUID)" size="34" />
                <input id="annUsername" placeholder="Username (e.g. annotator_1)" />
                <input id="annFullName" placeholder="Full Name (e.g. Ritu Das)" />
                <input id="annUpi" placeholder="UPI ID (e.g. ritudas@okaxis)" />
                <button onclick="saveAnnotator()">Save Annotator</button>
            </div>

            <h2>2. Project Actions</h2>
            <div class="row">
                <input id="projectId" type="number" value="3" style="width: 90px;" />
                <input id="datasetName" placeholder="Argilla dataset name" size="28" />
                <input id="workspaceName" value="assam_intent_p3" size="20" />
                <button onclick="syncArgilla()">Sync Argilla</button>
                <button onclick="refreshAll()">Refresh Stats & Payouts</button>
                <button onclick="exportJsonl()">Export JSONL</button>
            </div>

            <h2>3. Annotator QA & Payout Summary</h2>
            <table id="statsTable">
                <thead>
                <tr>
                    <th>ID</th><th>Username</th><th>Name</th><th>UPI</th>
                    <th>Submitted</th><th>Golden Acc %</th><th>QA Pass</th>
                    <th>Total ₹</th><th>Unpaid ₹</th><th>Paid ₹</th>
                </tr>
                </thead>
                <tbody></tbody>
            </table>

            <h2>4. Unpaid Payouts & Settle</h2>
            <div class="row">
                <input id="settleUserId" placeholder="Annotator ID to settle" size="30" />
                <input id="paymentRef" placeholder="UPI UTR / Payment Ref" size="24" />
                <button onclick="settlePayout()">Mark Paid</button>
            </div>
            <table id="unpaidTable">
                <thead>
                <tr><th>Project</th><th>User ID</th><th>Name</th><th>UPI ID</th><th>Tasks</th><th>Unpaid ₹</th></tr>
                </thead>
                <tbody></tbody>
            </table>

            <h2>Log</h2>
            <pre id="log">Ready.</pre>

            <script>
                const logEl = document.getElementById("log");
                const log = (msg) => { logEl.textContent = typeof msg === "string" ? msg : JSON.stringify(msg, null, 2); };
                const pid = () => Number(document.getElementById("projectId").value || 3);

                async function saveAnnotator() {
                const body = {
                    argilla_user_id: document.getElementById("annUserId").value.trim(),
                    username: document.getElementById("annUsername").value.trim(),
                    full_name: document.getElementById("annFullName").value.trim(),
                    upi_id: document.getElementById("annUpi").value.trim(),
                    active: true
                };
                const res = await fetch("/annotators", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
                });
                log(await res.json());
                await refreshAll();
                }

                async function syncArgilla() {
                const body = {
                    project_id: pid(),
                    dataset_name: document.getElementById("datasetName").value.trim(),
                    workspace: document.getElementById("workspaceName").value.trim() || "assam_intent_p3"
                };
                const res = await fetch("/sync/argilla", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
                });
                log(await res.json());
                await refreshAll();
                }

                async function refreshAll() {
                const [statsRes, unpaidRes] = await Promise.all([
                    fetch(`/stats?project_id=${pid()}`),
                    fetch(`/payouts/unpaid?project_id=${pid()}`)
                ]);
                const statsData = await statsRes.json();
                const unpaidData = await unpaidRes.json();

                const sBody = document.querySelector("#statsTable tbody");
                sBody.innerHTML = "";
                for (const r of (statsData.annotators || [])) {
                    sBody.innerHTML += `<tr>
                    <td>${r.argilla_user_id}</td>
                    <td>${r.username}</td>
                    <td>${r.full_name}</td>
                    <td>${r.upi_id}</td>
                    <td>${r.total_submitted}</td>
                    <td>${r.golden_accuracy_pct ?? "N/A"}</td>
                    <td>${r.meets_qa_threshold ? "PASS" : "LOW"}</td>
                    <td>${r.total_earned_inr}</td>
                    <td>${r.unpaid_payout_inr}</td>
                    <td>${r.paid_payout_inr}</td>
                    </tr>`;
                }

                const uBody = document.querySelector("#unpaidTable tbody");
                uBody.innerHTML = "";
                for (const r of (unpaidData.unpaid_payouts || [])) {
                    uBody.innerHTML += `<tr>
                    <td>${r.project_id}</td>
                    <td>${r.argilla_user_id}</td>
                    <td>${r.full_name}</td>
                    <td>${r.upi_id}</td>
                    <td>${r.unpaid_tasks}</td>
                    <td>${r.unpaid_inr}</td>
                    </tr>`;
                }
                log({ stats: statsData, unpaid: unpaidData });
                }

                async function settlePayout() {
                const body = {
                    project_id: pid(),
                    argilla_user_id: document.getElementById("settleUserId").value.trim(),
                    payment_ref: document.getElementById("paymentRef").value.trim()
                };
                const res = await fetch("/payouts/settle", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
                });
                log(await res.json());
                await refreshAll();
                }

                async function exportJsonl() {
                const res = await fetch(`/export/${pid()}`, { method: "POST" });
                log(await res.json());
                }

                refreshAll();
            </script>
            </body>
            </html>
            """