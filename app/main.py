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
import smtplib
from email.message import EmailMessage
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, field_validator
import yaml

load_dotenv()

from app.db import get_conn, init_db
from app.ops import backup_sqlite_db
from app.repository import Repository, verify_password

ADMIN_API_KEY = os.getenv("ADMIN_API_KEY", "").strip()
ADMIN_UI_USER = os.getenv("ADMIN_UI_USER", "admin")
ADMIN_UI_PASS = os.getenv("ADMIN_UI_PASS", "")
AUTH_SECRET = (
    os.getenv("AUTH_SECRET_KEY")
    or os.getenv("ADMIN_API_KEY")
    or "dev-secret-change-me"
).strip()
TOKEN_TTL_SECONDS = int(os.getenv("TOKEN_TTL_SECONDS", str(60 * 60 * 12)))

repo = Repository(db_path=os.getenv("DB_PATH", "data/operations.db"))
CONFIG_DIR = Path(os.getenv("CONFIG_DIR", "configs"))

DEFAULT_PII_PATTERNS: list[dict[str, str]] = [
    {"pattern": r"(?:\+91[\-\s]?|0)?[6-9]\d{9}\b", "replacement": "[PHONE]"},
    {"pattern": r"\b\d{4}[\s\-]?\d{4}[\s\-]?\d{4}\b", "replacement": "[AADHAAR]"},
    {"pattern": r"\b[a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9]{2,}\b", "replacement": "[UPI_OR_EMAIL]"},
]


# -------------------- Pydantic Schemas --------------------
class LoginRequest(BaseModel):
    username: str
    password: str
    portal: str | None = None  # "ops" | "studio" | None


class CreateUserRequest(BaseModel):
    username: str = Field(..., min_length=2)
    full_name: str = Field(..., min_length=1)
    role: str = Field(default="annotator")
    password: str = Field(..., min_length=6)
    permissions: dict[str, bool] | None = None
    phone: str = ""
    upi_id: str = ""
    bank_account_last4: str = ""
    ifsc_code: str = ""
    nda_signed: bool = False
    kyc_verified: bool = False

class SignupRequest(BaseModel):
    full_name: str
    username: str
    email: str
    phone: str = ""
    password: str = Field(min_length=6)


class StudioLoginRequest(BaseModel):
    username: str
    password: str


class TestAnswerItem(BaseModel):
    question_id: int
    selected_option: str
    justification: str = ""




class TestSubmitRequest(BaseModel):
    answers: list[TestAnswerItem]


class WorkerOnboardingRequest(BaseModel):
    guidelines_accepted: bool
    nda_signed: bool
    nda_version: str = Field(default="v1.0-2026", min_length=1)
    nda_signature_name: str = Field(..., min_length=2)
    full_name: str = Field(..., min_length=1)
    phone: str = Field(..., min_length=6)
    upi_id: str = Field(..., min_length=3)
    bank_account_number: str = Field(..., min_length=4)
    bank_account_last4: str = ""
    ifsc_code: str = Field(..., min_length=4)
    bank_branch: str = Field(..., min_length=1)
    kyc_pan_or_id: str = Field(..., min_length=4)
    kyc_address: str = Field(..., min_length=4)


class UpdateUserPermissionsRequest(BaseModel):
    permissions: dict[str, bool]


class AdminUpdateAnnotatorRequest(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    upi_id: str | None = None
    nda_signed: bool | None = None
    kyc_verified: bool | None = None
    active: bool | None = None


class ResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=6)
    require_change: bool = True


class ProjectCreateRequest(BaseModel):
    name: str = Field(..., min_length=1)
    client_name: str = Field(..., min_length=1)
    task_type: str = Field(default="classification", min_length=1)
    guidelines_md: str = ""
    labels: list[str] = Field(default_factory=list)
    rate_per_task_inr: float = Field(default=4.5, gt=0)
    min_golden_accuracy_pct: float = Field(default=85.0, ge=0.0, le=100.0)
    overlap_count: int = Field(default=2, ge=1, le=10)


class AssignProjectUsersRequest(BaseModel):
    user_ids: list[int] = Field(..., min_length=1)


class CreateDataSourceRequest(BaseModel):
    name: str = Field(..., min_length=1)
    provider: str = Field(..., min_length=1)  # "s3" | "google_drive" | "local_folder" | "url"
    source_uri: str = Field(..., min_length=1)
    file_format: str = Field(default="auto")  # "auto" | "jsonl" | "json" | "csv" | "txt" | "audio_files"
    auto_sync_enabled: bool = True
    poll_interval_minutes: int = Field(default=15, ge=1, le=1440)


class TaskImportItem(BaseModel):
    external_ref: str = ""
    payload: dict[str, Any] | None = None
    text: str | None = None
    prompt: str | None = None
    response_a: str | None = None
    response_b: str | None = None
    audio_url: str | None = None
    pre_transcript: str | None = None
    image_url: str | None = None
    video_url: str | None = None
    is_golden: bool = False
    expected_label: str | None = None
    required_overlap: int | None = None


class TasksImportRequest(BaseModel):
    tasks: list[TaskImportItem] = Field(..., min_length=1)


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
    user_id: int
    payment_ref: str = Field(..., min_length=1)
    tds_rate_pct: float = Field(default=0.0, ge=0.0, le=100.0)


class WorkerNextTaskRequest(BaseModel):
    project_id: int


class WorkerSubmitTaskRequest(BaseModel):
    human_label: str = Field(..., min_length=1)
    notes: str = ""
    time_spent_sec: int = Field(default=0, ge=0)

    @field_validator("human_label")
    @classmethod
    def strip_human_label(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("human_label cannot be empty")
        return trimmed


class WorkerProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=1)
    phone: str = ""
    upi_id: str = ""
    bank_account_number: str = ""
    bank_account_last4: str = ""
    ifsc_code: str = ""
    bank_branch: str = ""


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8)


class DeliverableRecord(BaseModel):
    task_id: int
    external_ref: str = ""
    text: str = ""
    audio_url: str | None = None
    image_url: str | None = None
    video_url: str | None = None
    transcript: str | None = None
    label: str = Field(..., min_length=1)
    submitted_at: str

    @field_validator("label")
    @classmethod
    def strip_non_empty(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Label cannot be empty or whitespace")
        return trimmed


def _send_selection_email(to_email: str, full_name: str, username: str) -> bool:
    host = os.getenv("SMTP_HOST", "").strip()
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "").strip()
    port = int(os.getenv("SMTP_PORT", "587"))
    sender = os.getenv("SMTP_FROM", user or "noreply@example.com").strip()

    if not host or not to_email:
        return False

    msg = EmailMessage()
    msg["Subject"] = "You have been selected as an Annotator!"
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(
        f"Hi {full_name},\n\n"
        f"Your qualification test has been reviewed and approved. Your annotator account (@{username}) is now active.\n"
        f"Sign in to Annotator Studio to review the guidelines, sign the NDA, and complete your KYC details.\n"
    )
    with smtplib.SMTP(host, port, timeout=15) as server:
        server.starttls()
        if user and password:
            server.login(user, password)
        server.send_message(msg)
    return True

# -------------------- Token & Auth Dependencies --------------------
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
) -> dict[str, Any]:
    if not authorization:
        raise HTTPException(status_code=401, detail="Authentication required")
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(status_code=401, detail="Invalid Bearer token format")

    payload = decode_session_token(parts[1].strip())
    username = str(payload.get("sub") or "").strip()
    if not username:
        raise HTTPException(status_code=401, detail="Invalid token subject")

    user = repo.get_user_by_username(username)
    if not user or not user.get("active"):
        raise HTTPException(status_code=401, detail="User account disabled or missing")
    return user


def require_staff(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user.get("role") not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Internal staff access required")
    return user


def require_owner(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user.get("role") != "owner":
        raise HTTPException(status_code=403, detail="Owner role required for this action")
    return user


def require_permission(permission_key: str):
    def _dependency(user: dict[str, Any] = Depends(require_staff)) -> dict[str, Any]:
        if user.get("role") == "owner":
            return user
        if not (user.get("permissions") or {}).get(permission_key, False):
            raise HTTPException(
                status_code=403,
                detail=f"Permission '{permission_key}' is required for this action",
            )
        return user

    return _dependency


def require_worker(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user.get("role") != "annotator":
        raise HTTPException(status_code=403, detail="Annotator Studio account required")
    return user


# -------------------- Helpers & Lifespan --------------------
def _load_optional_pii_patterns(project_id: int) -> list[dict[str, str]]:
    if not CONFIG_DIR.exists():
        return DEFAULT_PII_PATTERNS
    for cfg_file in sorted(CONFIG_DIR.glob("*.yaml")):
        raw = yaml.safe_load(cfg_file.read_text(encoding="utf-8"))
        if isinstance(raw, dict) and raw.get("project_id") == project_id:
            patterns = raw.get("pii_patterns")
            if isinstance(patterns, list) and patterns:
                return patterns
    return DEFAULT_PII_PATTERNS


def _scan_unredacted_pii(text: str, patterns: list[dict[str, str]]) -> list[str]:
    if not text:
        return []
    active_patterns = patterns or DEFAULT_PII_PATTERNS
    hits: list[str] = []
    for idx, rule in enumerate(active_patterns):
        pat = rule.get("pattern")
        if pat and re.search(pat, text):
            hits.append(rule.get("name") or f"pattern_{idx}")
    return hits


def _validate_and_prepare_export(
    records: list[dict[str, Any]],
    allowed_labels: list[str] | None,
    pii_patterns: list[dict[str, str]],
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    allowed = set(allowed_labels) if allowed_labels else None
    validated_rows: list[dict[str, Any]] = []
    label_counts: Counter[str] = Counter()
    errors: list[dict[str, Any]] = []

    for row in records:
        try:
            item = DeliverableRecord(**row)
            has_content = bool(
                item.text.strip() or item.audio_url or item.image_url or item.video_url
            )
            if not has_content:
                raise ValueError("Task has no text or media URL")
            if allowed is not None and item.label not in allowed:
                raise ValueError(f"Label '{item.label}' not in allowed project labels")
            for field_val in (item.text, item.transcript or ""):
                pii_hits = _scan_unredacted_pii(field_val, pii_patterns)
                if pii_hits:
                    raise ValueError(f"Potential unredacted PII matched: {', '.join(pii_hits)}")
            payload = item.model_dump(exclude_none=True)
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
            repo.run_due_auto_syncs()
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
    title="IndicOps — Unified Annotation, QA & Payout Engine",
    version="1.0.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# -------------------- Health & Auth --------------------
@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/auth/login")
def login(req: LoginRequest) -> dict[str, Any]:
    user = repo.get_user_by_username(req.username, include_hash=True)
    if not user or not user.get("active") or not verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username or password")

    clean_user = repo.get_user_by_id(int(user["id"]))
    assert clean_user is not None
    role = clean_user["role"]

    if req.portal == "ops" and role not in ("owner", "admin"):
        raise HTTPException(
            status_code=403,
            detail="Annotator accounts cannot sign in to the Admin Console. Use /studio instead.",
        )
    if req.portal == "studio" and role != "annotator":
        raise HTTPException(
            status_code=403,
            detail="Staff accounts cannot sign in to Annotator Studio. Use the Admin Console.",
        )

    token = create_session_token(clean_user["username"], role)
    repo.log_audit(
        event_type="user_login",
        actor=clean_user["username"],
        details={"role": role, "portal": req.portal or "unspecified"},
    )
    return {"access_token": token, "user": clean_user}


@app.get("/auth/me")
def get_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": user}


@app.get("/auth/users", dependencies=[Depends(require_owner)])
def list_users(role: str | None = None) -> dict[str, Any]:
    return {"users": repo.list_users(role=role)}


@app.post("/auth/users")
def create_user(
    req: CreateUserRequest, owner: dict[str, Any] = Depends(require_owner)
) -> dict[str, Any]:
    try:
        created = repo.create_user(
            username=req.username,
            full_name=req.full_name,
            role=req.role,
            password=req.password,
            must_change_password=True,
            permissions=req.permissions,
            phone=req.phone,
            upi_id=req.upi_id,
            bank_account_last4=req.bank_account_last4,
            ifsc_code=req.ifsc_code,
            nda_signed=req.nda_signed,
            kyc_verified=req.kyc_verified,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=409, detail=f"User '{req.username}' already exists") from exc

    repo.log_audit(
        event_type="user_created",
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
    updated = repo.update_user_permissions(username, req.permissions)
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    repo.log_audit(
        event_type="user_permissions_updated",
        actor=owner["username"],
        details={"target_user": username, "permissions": updated["permissions"]},
    )
    return {"status": "updated", "user": updated}


@app.patch("/auth/users/{username}/toggle")
def toggle_user_status(
    username: str, owner: dict[str, Any] = Depends(require_owner)
) -> dict[str, Any]:
    if username.strip().lower() == owner["username"]:
        raise HTTPException(status_code=400, detail="Cannot disable your own owner account")
    target = repo.get_user_by_username(username)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    updated = repo.set_user_active(username, not bool(target["active"]))
    assert updated is not None
    repo.log_audit(
        event_type="user_status_toggled",
        actor=owner["username"],
        details={"username": updated["username"], "active": updated["active"]},
    )
    return {"status": "updated", "username": updated["username"], "active": updated["active"]}


@app.post("/auth/users/{username}/reset-password")
def reset_user_password(
    username: str,
    req: ResetPasswordRequest,
    owner: dict[str, Any] = Depends(require_owner),
) -> dict[str, Any]:
    try:
        updated = repo.reset_user_password(
            username, req.new_password, require_change=req.require_change
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    repo.log_audit(
        event_type="user_password_reset",
        actor=owner["username"],
        details={"username": updated["username"], "require_change": req.require_change},
    )
    return {"status": "password_reset", "user": updated}


@app.delete("/auth/users/{username}")
def delete_user_account(
    username: str,
    owner: dict[str, Any] = Depends(require_owner),
) -> dict[str, Any]:
    if username.strip().lower() == owner["username"]:
        raise HTTPException(status_code=400, detail="Cannot delete your own owner account")
    try:
        res = repo.delete_user(username=username)
    except ValueError as exc:
        status_code = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc

    repo.log_audit(
        event_type="user_deleted",
        actor=owner["username"],
        details={"username": res["username"], "role": res["role"]},
    )
    return res


# -------------------- Internal Console: Projects, Sources, Tasks & QA --------------------
@app.get("/projects")
def list_projects(_staff: dict[str, Any] = Depends(require_staff)) -> dict[str, Any]:
    return {"projects": repo.list_projects()}


@app.post("/projects")
def create_project(
    req: ProjectCreateRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    proj = repo.create_project(
        name=req.name,
        client_name=req.client_name,
        task_type=req.task_type,
        guidelines_md=req.guidelines_md,
        labels=req.labels,
        rate_per_task_inr=req.rate_per_task_inr,
        min_golden_accuracy_pct=req.min_golden_accuracy_pct,
        overlap_count=req.overlap_count,
    )
    repo.log_audit(
        event_type="project_created",
        actor=user["username"],
        details={"project_id": proj["id"], "name": proj["name"]},
    )
    return {"status": "created", "project": proj}


@app.delete("/projects/{project_id}")
def delete_project(
    project_id: int,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    try:
        res = repo.delete_project(project_id=project_id)
    except ValueError as exc:
        status_code = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc

    repo.log_audit(
        event_type="project_deleted",
        actor=user["username"],
        details={"project_id": project_id, "name": res["name"]},
    )
    return res


@app.get("/projects/{project_id}/assignments")
def get_project_assignments(
    project_id: int, _staff: dict[str, Any] = Depends(require_staff)
) -> dict[str, Any]:
    if not repo.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    return {"project_id": project_id, "assignments": repo.list_project_assignments(project_id)}


@app.post("/projects/{project_id}/assignments")
def assign_project_users(
    project_id: int,
    req: AssignProjectUsersRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    proj = repo.get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    added = repo.assign_users_to_project(project_id, req.user_ids)
    repo.log_audit(
        event_type="project_users_assigned",
        actor=user["username"],
        details={"project_id": project_id, "user_ids": req.user_ids, "added": added},
    )
    return {
        "status": "assigned",
        "project_id": project_id,
        "added": added,
        "assignments": repo.list_project_assignments(project_id),
    }


@app.delete("/projects/{project_id}/assignments/{user_id}")
def delete_project_assignment(
    project_id: int,
    user_id: int,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    if not repo.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    removed = repo.remove_project_assignment(project_id=project_id, user_id=user_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Assignment not found")
    repo.log_audit(
        event_type="project_user_unassigned",
        actor=user["username"],
        details={"project_id": project_id, "user_id": user_id},
    )
    return {
        "status": "removed",
        "project_id": project_id,
        "user_id": user_id,
        "assignments": repo.list_project_assignments(project_id),
    }


@app.get("/projects/{project_id}/sources")
def list_project_sources(
    project_id: int, _staff: dict[str, Any] = Depends(require_staff)
) -> dict[str, Any]:
    if not repo.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    return {"project_id": project_id, "sources": repo.list_data_sources(project_id=project_id)}


@app.post("/projects/{project_id}/sources")
def create_project_source(
    project_id: int,
    req: CreateDataSourceRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    if not repo.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    try:
        src = repo.create_data_source(
            project_id=project_id,
            name=req.name,
            provider=req.provider,
            source_uri=req.source_uri,
            file_format=req.file_format,
            auto_sync_enabled=req.auto_sync_enabled,
            poll_interval_minutes=req.poll_interval_minutes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    repo.log_audit(
        event_type="data_source_created",
        actor=user["username"],
        details={
            "project_id": project_id,
            "source_id": src["id"],
            "provider": src["provider"],
            "file_format": src.get("file_format", req.file_format),
            "source_uri": src["source_uri"],
        },
    )
    return {"status": "created", "source": src}


@app.post("/sources/{source_id}/sync")
def sync_source_now(
    source_id: int,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    try:
        return repo.sync_data_source(source_id=source_id, actor=user["username"])
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/sources/{source_id}")
def delete_source(
    source_id: int,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    try:
        res = repo.delete_data_source(source_id=source_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    repo.log_audit(
        event_type="data_source_deleted",
        actor=user["username"],
        details={"source_id": source_id, "name": res["name"]},
    )
    return res


@app.post("/projects/{project_id}/tasks/import")
def import_project_tasks(
    project_id: int,
    req: TasksImportRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    proj = repo.get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    normalized: list[dict[str, Any]] = []
    for item in req.tasks:
        payload = dict(item.payload) if item.payload else {}
        if item.text is not None and "text" not in payload:
            payload["text"] = item.text
        if item.prompt is not None and "prompt" not in payload:
            payload["prompt"] = item.prompt
        if item.response_a is not None and "response_a" not in payload:
            payload["response_a"] = item.response_a
        if item.response_b is not None and "response_b" not in payload:
            payload["response_b"] = item.response_b
        if item.audio_url is not None and "audio_url" not in payload:
            payload["audio_url"] = item.audio_url
        if item.pre_transcript is not None and "pre_transcript" not in payload:
            payload["pre_transcript"] = item.pre_transcript
        if item.image_url is not None and "image_url" not in payload:
            payload["image_url"] = item.image_url
        if item.video_url is not None and "video_url" not in payload:
            payload["video_url"] = item.video_url

        normalized.append(
            {
                "external_ref": item.external_ref,
                "payload": payload,
                "is_golden": item.is_golden,
                "expected_label": item.expected_label,
                "required_overlap": item.required_overlap or proj["overlap_count"],
            }
        )

    inserted = repo.import_tasks(
        project_id=project_id,
        items=normalized,
        default_overlap=int(proj["overlap_count"]),
    )
    repo.log_audit(
        event_type="tasks_imported",
        actor=user["username"],
        details={"project_id": project_id, "imported_count": inserted},
    )
    return {"status": "imported", "project_id": project_id, "imported_count": inserted}


@app.delete("/projects/{project_id}/tasks/{task_id}")
def delete_project_task(
    project_id: int,
    task_id: int,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    try:
        res = repo.delete_task(project_id=project_id, task_id=task_id)
    except ValueError as exc:
        status_code = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc

    repo.log_audit(
        event_type="task_deleted",
        actor=user["username"],
        details={"project_id": project_id, "task_id": task_id},
    )
    return res


@app.get("/qa/adjudication")
def get_adjudication_queue(
    project_id: int, _staff: dict[str, Any] = Depends(require_staff)
) -> dict[str, Any]:
    if not repo.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    return {
        "project_id": project_id,
        "tasks": repo.list_disputed_tasks(project_id=project_id),
    }


@app.post("/qa/adjudicate")
def post_adjudicate_task(
    req: AdjudicateTaskRequest,
    user: dict[str, Any] = Depends(require_permission("adjudicate_qa")),
) -> dict[str, Any]:
    proj = repo.get_project(req.project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    if proj.get("labels") and req.final_label not in proj["labels"]:
        raise HTTPException(
            status_code=422,
            detail=f"Label '{req.final_label}' not in allowed project labels",
        )
    try:
        result = repo.adjudicate_task(
            project_id=req.project_id,
            task_id=req.task_id,
            final_label=req.final_label,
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


# -------------------- Internal Console: Annotators & Payouts --------------------
@app.get("/stats")
def annotator_stats(
    project_id: int | None = None,
    _staff: dict[str, Any] = Depends(require_staff),
) -> dict[str, Any]:
    stats = repo.get_annotator_stats(project_id=project_id)
    threshold = 85.0
    if project_id is not None:
        proj = repo.get_project(project_id)
        if proj:
            threshold = float(proj.get("min_golden_accuracy_pct") or 85.0)
    for row in stats:
        acc = row.get("golden_accuracy_pct")
        row["meets_qa_threshold"] = True if acc is None else float(acc) >= threshold
    return {"annotators": stats}


@app.get("/annotators")
def get_annotators(_staff: dict[str, Any] = Depends(require_staff)) -> dict[str, Any]:
    return {"annotators": repo.list_users(role="annotator")}


@app.patch("/annotators/{username}")
def update_annotator_compliance(
    username: str,
    req: AdminUpdateAnnotatorRequest,
    user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    updated = repo.admin_update_annotator_compliance(
        username,
        full_name=req.full_name,
        phone=req.phone,
        upi_id=req.upi_id,
        nda_signed=req.nda_signed,
        kyc_verified=req.kyc_verified,
        active=req.active,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Annotator not found")
    repo.log_audit(
        event_type="annotator_updated",
        actor=user["username"],
        details={"username": updated["username"]},
    )
    return {"status": "updated", "annotator": updated}


@app.delete("/annotators/{username}")
def delete_annotator(
    username: str,
    user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    target = repo.get_user_by_username(username)
    if not target or target.get("role") != "annotator":
        raise HTTPException(status_code=404, detail="Annotator not found")
    try:
        res = repo.delete_user(username=username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    repo.log_audit(
        event_type="annotator_deleted",
        actor=user["username"],
        details={"username": res["username"]},
    )
    return res


@app.get("/payouts/unpaid")
def get_unpaid_payouts(
    project_id: int | None = None,
    _staff: dict[str, Any] = Depends(require_staff),
) -> dict[str, Any]:
    return {"unpaid_payouts": repo.get_unpaid_payouts(project_id=project_id)}


@app.post("/payouts/settle")
def settle_payout(
    req: PayoutSettleRequest,
    user: dict[str, Any] = Depends(require_permission("settle_payouts")),
) -> dict[str, Any]:
    try:
        result = repo.settle_payout(
            project_id=req.project_id,
            user_id=req.user_id,
            payment_ref=req.payment_ref,
            settled_by=user["username"],
            tds_rate_pct=req.tds_rate_pct,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    repo.log_audit(
        event_type="payout_settled",
        actor=user["username"],
        details={
            "project_id": req.project_id,
            "user_id": req.user_id,
            "payment_ref": req.payment_ref,
            "net_inr": result["net_inr"],
        },
    )
    return result


@app.get("/payouts/batches")
def get_payout_batches(
    project_id: int | None = None,
    _staff: dict[str, Any] = Depends(require_staff),
) -> dict[str, Any]:
    return {"batches": repo.list_payout_batches(project_id=project_id)}


@app.post("/export/{project_id}")
def export_client_dataset(
    project_id: int,
    user: dict[str, Any] = Depends(require_permission("export_and_backup")),
) -> dict[str, Any]:
    proj = repo.get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    raw_records = repo.fetch_deliverable_records(project_id=project_id)
    pii_patterns = _load_optional_pii_patterns(project_id)
    validated_records, label_distribution = _validate_and_prepare_export(
        raw_records, proj.get("labels"), pii_patterns
    )

    export_dir = Path("exports")
    export_dir.mkdir(parents=True, exist_ok=True)
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", str(proj["name"]).lower()).strip("_") or f"project_{project_id}"
    output_path = export_dir / f"{safe_slug}_deliverable.jsonl"
    manifest_path = export_dir / f"{safe_slug}_manifest.json"

    jsonl_lines = [json.dumps(item, ensure_ascii=False) + "\n" for item in validated_records]
    jsonl_bytes = "".join(jsonl_lines).encode("utf-8")
    output_path.write_bytes(jsonl_bytes)

    sha256_digest = hashlib.sha256(jsonl_bytes).hexdigest()
    exported_at = datetime.now(timezone.utc).isoformat()
    manifest = {
        "project_id": project_id,
        "project_name": proj["name"],
        "client_name": proj["client_name"],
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
        "client_name": proj["client_name"],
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
    limit: int = Query(default=35, ge=1, le=200),
    _staff: dict[str, Any] = Depends(require_staff),
) -> dict[str, Any]:
    return {"audit_logs": repo.list_audit_logs(limit=limit)}


@app.get("/ops/status")
def get_servers_status(_staff: dict[str, Any] = Depends(require_staff)) -> dict[str, Any]:
    checked_at = datetime.now(timezone.utc).isoformat()
    services: list[dict[str, Any]] = [
        {
            "id": "fastapi",
            "name": "FastAPI Engine",
            "status": "online",
            "latency_ms": 1,
            "detail": "v1.0.0 native studio",
        }
    ]

    t0 = time.perf_counter()
    try:
        with get_conn(repo.db_path) as conn:
            conn.execute("SELECT 1").fetchone()
        db_ms = round((time.perf_counter() - t0) * 1000, 1)
        services.append(
            {
                "id": "sqlite",
                "name": "SQLite Store",
                "status": "online",
                "latency_ms": db_ms,
                "detail": repo.db_path,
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

    overall = "online" if all(s["status"] == "online" for s in services) else "offline"
    return {
        "overall": overall,
        "checked_at": checked_at,
        "services": services,
    }


# -------------------- Annotator Studio Routes (/worker/*) --------------------
def create_scoped_token(
    *, subject: str, scope: str, app_id: int, ttl_seconds: int = 3600
) -> str:
    payload = {
        "sub": subject,
        "scope": scope,
        "app_id": int(app_id),
        "exp": int(time.time()) + int(ttl_seconds),
    }
    b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(AUTH_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def require_applicant_test_token(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing applicant test token")
    raw_token = authorization.split(" ", 1)[1].strip()
    try:
        b64, sig = raw_token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Malformed applicant test token") from exc

    expected_sig = hmac.new(
        AUTH_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        raise HTTPException(status_code=401, detail="Invalid applicant test token signature")

    try:
        payload = json.loads(_b64url_decode(b64).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid applicant test token payload") from exc

    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="Applicant test token expired")
    if payload.get("scope") != "applicant_test" or not payload.get("app_id"):
        raise HTTPException(status_code=401, detail="Invalid applicant test token scope")
    return payload


# -------------------- Annotator Studio & Signup Routes --------------------
@app.get("/auth/signup/test-questions")
def get_signup_test_questions() -> dict[str, Any]:
    return {"questions": repo.list_test_questions(include_answers=False)}

@app.post("/auth/signup")
def signup_annotator(req: SignupRequest) -> dict[str, Any]:
    try:
        app_row = repo.register_applicant(
            full_name=req.full_name,
            username=req.username,
            email=req.email,
            phone=req.phone,
            password=req.password,
        )
        repo.log_audit(
            "annotator_signup",
            app_row["username"],
            {"application_id": app_row["id"]},
        )
        test_token = create_scoped_token(
            subject=app_row["username"], scope="applicant_test", app_id=int(app_row["id"])
        )
        return {
            "state": "test_pending",
            "applicant": app_row,
            "test_token": test_token,
            "questions": repo.list_test_questions(include_answers=False),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/auth/signup/test-submit")
def submit_signup_test(
    req: TestSubmitRequest,
    applicant_ctx: dict[str, Any] = Depends(require_applicant_test_token),
) -> dict[str, Any]:
    try:
        graded = repo.submit_qualification_test(
            application_id=int(applicant_ctx["app_id"]),
            answers=[a.model_dump() for a in req.answers],
        )
        repo.log_audit(
            "qualification_test_submitted",
            graded["username"],
            {
                "application_id": graded["id"],
                "score_pct": graded["test_score_pct"],
                "passed": graded["test_passed"],
            },
        )
        return {
            "state": "awaiting_review",
            "message": "You will be mailed when you are selected as an annotator.",
            "applicant": graded,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/auth/studio-login")
def studio_login(req: StudioLoginRequest) -> dict[str, Any]:
    clean_user = req.username.strip().lower()
    user_with_hash = repo.get_user_by_username(clean_user, include_hash=True)
    if user_with_hash:
        if not user_with_hash.get("active"):
            raise HTTPException(status_code=403, detail="Account is inactive.")
        if not verify_password(req.password, user_with_hash["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid credentials.")
        clean_user_obj = repo.get_user_by_id(int(user_with_hash["id"]))
        assert clean_user_obj is not None
        if clean_user_obj.get("role") != "annotator":
            raise HTTPException(
                status_code=403,
                detail="This login screen is for Annotator Studio accounts only.",
            )
        token = create_session_token(clean_user_obj["username"], clean_user_obj["role"])
        repo.log_audit(
            event_type="user_login",
            actor=clean_user_obj["username"],
            details={"role": clean_user_obj["role"], "portal": "studio"},
        )
        return {
            "state": "registered",
            "token": token,
            "access_token": token,
            "user": clean_user_obj,
        }

    app_with_hash = repo.get_application_by_username(clean_user, include_hash=True)
    if not app_with_hash or not verify_password(req.password, app_with_hash["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username or password.")

    public_app = repo.get_application(int(app_with_hash["id"]))
    if app_with_hash["status"] == "test_pending":
        test_token = create_scoped_token(
            subject=app_with_hash["username"],
            scope="applicant_test",
            app_id=int(app_with_hash["id"]),
        )
        return {
            "state": "test_pending",
            "applicant": public_app,
            "test_token": test_token,
            "questions": repo.list_test_questions(include_answers=False),
        }

    if app_with_hash["status"] == "rejected":
        raise HTTPException(
            status_code=403, detail="Your annotator application was not selected."
        )

    return {
        "state": "awaiting_review",
        "message": "You will be mailed when you are selected as an annotator.",
        "applicant": public_app,
    }


@app.get("/admin/signups")
def admin_list_signups(
    _user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    return {"applications": repo.list_applications()}


@app.post("/admin/signups/{application_id}/approve")
def admin_approve_signup(
    application_id: int,
    current_user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    try:
        result = repo.approve_application(
            application_id, reviewed_by=current_user["username"]
        )
        emailed = _send_selection_email(
            to_email=result["user"].get("email", ""),
            full_name=result["user"]["full_name"],
            username=result["user"]["username"],
        )
        repo.log_audit(
            "annotator_signup_approved",
            current_user["username"],
            {
                "application_id": application_id,
                "username": result["user"]["username"],
                "emailed": emailed,
            },
        )
        return {**result, "email_sent": emailed}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/admin/signups/{application_id}/reject")
def admin_reject_signup(
    application_id: int,
    current_user: dict[str, Any] = Depends(require_permission("manage_annotators")),
) -> dict[str, Any]:
    try:
        result = repo.reject_application(
            application_id, reviewed_by=current_user["username"]
        )
        repo.log_audit(
            "annotator_signup_rejected",
            current_user["username"],
            {"application_id": application_id},
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/worker/onboarding")
def worker_onboarding(
    req: WorkerOnboardingRequest,
    request: Request,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    forwarded_for = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    client_ip = forwarded_for or (request.client.host if request.client else "")
    user_agent = request.headers.get("user-agent", "")

    try:
        updated_user = repo.complete_worker_onboarding(
            int(current_user["id"]),
            guidelines_accepted=req.guidelines_accepted,
            nda_signed=req.nda_signed,
            nda_version=req.nda_version,
            nda_signature_name=req.nda_signature_name,
            nda_ip_address=client_ip,
            nda_user_agent=user_agent,
            full_name=req.full_name,
            phone=req.phone,
            upi_id=req.upi_id,
            bank_account_number=req.bank_account_number,
            ifsc_code=req.ifsc_code,
            bank_branch=req.bank_branch,
            kyc_pan_or_id=req.kyc_pan_or_id,
            kyc_address=req.kyc_address,
        )
        repo.log_audit(
            "annotator_onboarding_completed",
            updated_user["username"],
            {
                "user_id": updated_user["id"],
                "nda_version": updated_user.get("nda_version"),
                "nda_accepted_at": updated_user.get("nda_accepted_at"),
                "nda_signature_name": updated_user.get("nda_signature_name"),
                "ip_address": client_ip,
            },
        )
        return {"status": "completed", "user": updated_user}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/worker/dashboard")
def worker_dashboard(worker: dict[str, Any] = Depends(require_worker)) -> dict[str, Any]:
    return repo.get_worker_dashboard(int(worker["id"]))


@app.post("/worker/tasks/next")
def worker_next_task(
    req: WorkerNextTaskRequest,
    worker: dict[str, Any] = Depends(require_worker),
) -> dict[str, Any]:
    try:
        task = repo.claim_next_task(
            project_id=req.project_id, user_id=int(worker["id"])
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return {"task": task}


@app.post("/worker/tasks/{task_id}/submit")
def worker_submit_task(
    task_id: int,
    req: WorkerSubmitTaskRequest,
    worker: dict[str, Any] = Depends(require_worker),
) -> dict[str, Any]:
    try:
        return repo.submit_or_edit_annotation(
            task_id=task_id,
            user_id=int(worker["id"]),
            human_label=req.human_label,
            notes=req.notes,
            time_spent_sec=req.time_spent_sec,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put("/worker/profile")
def worker_update_profile(
    req: WorkerProfileUpdateRequest,
    worker: dict[str, Any] = Depends(require_worker),
) -> dict[str, Any]:
    try:
        updated = repo.update_own_profile(
            int(worker["id"]),
            full_name=req.full_name,
            phone=req.phone,
            upi_id=req.upi_id,
            bank_account_number=req.bank_account_number,
            bank_account_last4=req.bank_account_last4,
            ifsc_code=req.ifsc_code,
            bank_branch=req.bank_branch,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    repo.log_audit(
        event_type="worker_profile_updated",
        actor=worker["username"],
        details={"upi_id": updated["upi_id"], "phone": updated["phone"]},
    )
    return {"status": "updated", "user": updated}


@app.post("/worker/change-password")
def worker_change_password(
    req: ChangePasswordRequest,
    worker: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        updated = repo.change_own_password(
            int(worker["id"]), req.current_password, req.new_password
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    repo.log_audit(
        event_type="password_changed",
        actor=worker["username"],
        details={},
    )
    return {"status": "password_updated", "user": updated}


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
            headers={"WWW-Authenticate": 'Basic realm="IndicOps Admin"'},
        )

    return FileResponse(Path(__file__).resolve().parent / "static" / "admin_ui.html")


@app.put("/projects/{project_id}")
def update_project(
    project_id: int,
    req: ProjectCreateRequest,
    user: dict[str, Any] = Depends(require_permission("manage_projects")),
) -> dict[str, Any]:
    try:
        proj = repo.update_project(
            project_id=project_id,
            name=req.name,
            client_name=req.client_name,
            task_type=req.task_type,
            guidelines_md=req.guidelines_md,
            labels=req.labels,
            rate_per_task_inr=req.rate_per_task_inr,
            min_golden_accuracy_pct=req.min_golden_accuracy_pct,
            overlap_count=req.overlap_count,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    repo.log_audit(
        event_type="project_updated",
        actor=user["username"],
        details={"project_id": proj["id"], "name": proj["name"]},
    )
    return {"status": "updated", "project": proj}

from fastapi.responses import PlainTextResponse
import json


from fastapi.responses import PlainTextResponse


@app.get("/projects/{project_id}/export")
def export_project_annotations(
    project_id: int,
    format: str = "jsonl",
    approved_only: bool = False,
    exclude_golden: bool = False,
    _user: dict[str, Any] = Depends(require_permission("export_and_backup")),
):
    proj = repo.get_project(int(project_id))
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    with repo._conn() as conn:
        ann_cols = {
            row["name"] if isinstance(row, dict) else row[1]
            for row in conn.execute("PRAGMA table_info(annotations)").fetchall()
        }
        ts_col = next(
            (c for c in ("created_at", "submitted_at", "updated_at", "timestamp") if c in ann_cols),
            None,
        )
        ts_select = f"a.{ts_col} AS submitted_at" if ts_col else "'' AS submitted_at"

        query = f"""
            SELECT
                t.id AS task_id,
                t.external_ref,
                t.payload_json,
                t.is_golden,
                t.expected_label,
                t.status AS task_status,
                a.id AS annotation_id,
                a.user_id AS annotator_id,
                u.username AS annotator_username,
                a.human_label,
                a.notes,
                a.time_spent_sec,
                a.payout_status,
                {ts_select}
            FROM tasks t
            JOIN annotations a ON a.task_id = t.id
            LEFT JOIN users u ON u.id = a.user_id
            WHERE t.project_id = ?
        """
        params: list[Any] = [int(project_id)]
        if approved_only:
            query += " AND LOWER(COALESCE(a.payout_status, '')) IN ('approved', 'paid')"
        if exclude_golden:
            query += " AND COALESCE(t.is_golden, 0) = 0"
        query += " ORDER BY t.id ASC, a.id ASC"

        rows = conn.execute(query, params).fetchall()

    records = []
    for r in rows:
        d = dict(r)
        try:
            payload = json.loads(d.pop("payload_json", "{}") or "{}")
        except Exception:
            payload = {}

        records.append(
            {
                "project_id": int(project_id),
                "project_name": proj["name"],
                "task_type": proj.get("task_type", "classification"),
                "task_id": d["task_id"],
                "external_ref": d.get("external_ref") or "",
                "annotation_id": d["annotation_id"],
                "annotator_username": d.get("annotator_username") or "",
                "label": d["human_label"],
                "transcript_or_notes": d.get("notes") or "",
                "payout_status": d.get("payout_status") or "pending",
                "is_golden": bool(d.get("is_golden")),
                "expected_label": d.get("expected_label"),
                "time_spent_sec": d.get("time_spent_sec"),
                "submitted_at": d.get("submitted_at") or "",
                "payload": payload,
            }
        )

    if format.lower() == "json":
        return {"project_id": int(project_id), "count": len(records), "items": records}

    jsonl_body = "\n".join(json.dumps(item, ensure_ascii=False) for item in records)
    filename = f"project_{project_id}_annotations.jsonl"
    return Response(
        content=jsonl_body,
        media_type="application/x-ndjson; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

@app.get("/projects/{project_id}/export")
def export_project_annotations(
    project_id: int,
    format: str = "jsonl",
    approved_only: bool = False,
    exclude_golden: bool = False,
    owner: dict[str, Any] = Depends(require_owner),
):
    proj = repo.get_project(int(project_id))
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    with repo._conn() as conn:
        ann_cols = {
            row["name"] if isinstance(row, dict) else row[1]
            for row in conn.execute("PRAGMA table_info(annotations)").fetchall()
        }
        ts_col = next(
            (c for c in ("created_at", "submitted_at", "updated_at", "timestamp") if c in ann_cols),
            None,
        )
        ts_select = f"a.{ts_col} AS submitted_at" if ts_col else "'' AS submitted_at"

        query = f"""
            SELECT
                t.id AS task_id,
                t.external_ref,
                t.payload_json,
                t.is_golden,
                t.expected_label,
                t.status AS task_status,
                a.id AS annotation_id,
                a.user_id AS annotator_id,
                u.username AS annotator_username,
                a.human_label,
                a.notes,
                a.time_spent_sec,
                a.payout_status,
                {ts_select}
            FROM tasks t
            JOIN annotations a ON a.task_id = t.id
            LEFT JOIN users u ON u.id = a.user_id
            WHERE t.project_id = ?
        """
        params: list[Any] = [int(project_id)]
        if approved_only:
            query += " AND LOWER(COALESCE(a.payout_status, '')) IN ('approved', 'paid')"
        if exclude_golden:
            query += " AND COALESCE(t.is_golden, 0) = 0"
        query += " ORDER BY t.id ASC, a.id ASC"

        rows = conn.execute(query, params).fetchall()

    records = []
    for r in rows:
        d = dict(r)
        try:
            payload = json.loads(d.pop("payload_json", "{}") or "{}")
        except Exception:
            payload = {}

        records.append(
            {
                "project_id": int(project_id),
                "project_name": proj["name"],
                "task_type": proj.get("task_type", "classification"),
                "task_id": d["task_id"],
                "external_ref": d.get("external_ref") or "",
                "annotation_id": d["annotation_id"],
                "annotator_username": d.get("annotator_username") or "",
                "label": d["human_label"],
                "transcript_or_notes": d.get("notes") or "",
                "payout_status": d.get("payout_status") or "pending",
                "is_golden": bool(d.get("is_golden")),
                "expected_label": d.get("expected_label"),
                "time_spent_sec": d.get("time_spent_sec"),
                "submitted_at": d.get("submitted_at") or "",
                "payload": payload,
            }
        )

    repo.log_audit(
        event_type="project_annotations_exported",
        actor=owner["username"],
        details={
            "project_id": int(project_id),
            "mode": "approved_only" if approved_only else "all_without_adjudication_check",
            "exported_count": len(records),
        },
    )

    if format.lower() == "json":
        return {"project_id": int(project_id), "count": len(records), "items": records}

    jsonl_body = "\n".join(json.dumps(item, ensure_ascii=False) for item in records)
    filename = f"project_{project_id}_annotations.jsonl"
    return Response(
        content=jsonl_body,
        media_type="application/x-ndjson; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
