from __future__ import annotations

import os
from app.repository import Repository

DB_PATH = os.getenv("DB_PATH", "data/operations.db")


def main() -> None:
    repo = Repository(db_path=DB_PATH)

    owner = repo.get_user_by_username("owner_test")
    if not owner:
        owner = repo.create_user(
            username="davidson",
            full_name="Davidson Mochahari",
            role="owner",
            password="Davidson@test",
            must_change_password=False,
        )
        print(f"Created owner: {owner['username']} (id={owner['id']})")
    else:
        print(f"Owner already exists: {owner['username']} (id={owner['id']})")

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
        print(f"Created annotator: {annotator['username']} (id={annotator['id']})")
    else:
        print(f"Annotator already exists: {annotator['username']} (id={annotator['id']})")


if __name__ == "__main__":
    main()