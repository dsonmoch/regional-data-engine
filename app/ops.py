from __future__ import annotations

from contextlib import closing
from datetime import datetime, timezone
import os
from pathlib import Path
import sqlite3

import httpx

from app.db import resolve_db_path


def backup_sqlite_db(backup_dir: str | None = None) -> str:
    """Creates an online, lock-safe SQLite snapshot and retains the last 14 backups."""
    target_dir = Path(backup_dir or os.getenv("BACKUP_DIR") or "data/backups")
    target_dir.mkdir(parents=True, exist_ok=True)

    source_db = resolve_db_path()
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    dest_path = target_dir / f"operations_{ts}.db"

    with closing(sqlite3.connect(str(source_db), timeout=30.0)) as src, closing(
        sqlite3.connect(str(dest_path), timeout=30.0)
    ) as dst:
        with dst:
            src.backup(dst)

    backups = sorted(target_dir.glob("operations_*.db"))
    for old in backups[:-14]:
        old.unlink(missing_ok=True)

    return str(dest_path)


async def trigger_upi_payout_gateway(
    upi_id: str,
    full_name: str,
    amount_inr: float,
    reference_id: str,
) -> dict[str, str]:
    """
    Dispatches UPI payout via RazorpayX if RAZORPAYX_KEY_ID is configured,
    otherwise returns manual_upi mode so admin can settle with UTR.
    """
    key_id = os.getenv("RAZORPAYX_KEY_ID", "").strip()
    key_secret = os.getenv("RAZORPAYX_KEY_SECRET", "").strip()
    account_number = os.getenv("RAZORPAYX_ACCOUNT_NUMBER", "").strip()

    if not (key_id and key_secret and account_number):
        return {
            "gateway": "manual_upi",
            "gateway_payout_id": "",
            "status": "settled",
        }

    payload = {
        "account_number": account_number,
        "amount": int(round(amount_inr * 100)),  # paise
        "currency": "INR",
        "mode": "UPI",
        "purpose": "payout",
        "fund_account": {
            "account_type": "vpa",
            "vpa": {"address": upi_id},
            "contact": {"name": full_name, "type": "vendor"},
        },
        "queue_if_low_balance": True,
        "reference_id": reference_id,
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://api.razorpay.com/v1/payouts",
            auth=(key_id, key_secret),
            json=payload,
        )
        resp.raise_for_status()
        data = resp.json()
        return {
            "gateway": "razorpayx",
            "gateway_payout_id": data["id"],
            "status": data.get("status", "processing"),
        }