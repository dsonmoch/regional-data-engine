import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
import httpx
from app.db import DB_PATH, get_conn


def backup_sqlite_db(backup_dir: str = "data/backups") -> str:
    """Creates an online, lock-safe SQLite snapshot and retains the last 14 backups."""
    Path(backup_dir).mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    dest_path = str(Path(backup_dir) / f"operations_{ts}.db")

    src = sqlite3.connect(DB_PATH)
    dst = sqlite3.connect(dest_path)
    with dst:
        src.backup(dst)
    dst.close()
    src.close()

    # Keep only the 14 most recent backups
    backups = sorted(Path(backup_dir).glob("operations_*.db"))
    for old in backups[:-14]:
        old.unlink(missing_ok=True)

    return dest_path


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
    key_id = os.getenv("RAZORPAYX_KEY_ID", "")
    key_secret = os.getenv("RAZORPAYX_KEY_SECRET", "")
    account_number = os.getenv("RAZORPAYX_ACCOUNT_NUMBER", "")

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