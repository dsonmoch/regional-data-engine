from collections import Counter
from datetime import datetime, timezone
from app.db import get_conn


def resolve_task_consensus(project_id: int, rate_inr: float = 4.5) -> dict[str, int]:
    """Resolves single-annotator and multi-annotator overlap tasks and promotes agreed rows."""
    agreed = 0
    disagreed = 0
    now = datetime.now(timezone.utc).isoformat()

    with get_conn() as conn:
        has_tasks = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks'"
        ).fetchone()
        if not has_tasks:
            return {"agreed": 0, "needs_adjudication": 0}

        ann_cols = {
            r["name"]
            for r in conn.execute("PRAGMA table_info(annotations)").fetchall()
        }
        user_col = "argilla_user_id" if "argilla_user_id" in ann_cols else "annotator_email"
        label_col = "primary_label" if "primary_label" in ann_cols else "human_label"

        tasks = conn.execute(
            """
            SELECT id, redacted_text, is_golden, golden_label, required_annotations
            FROM tasks
            WHERE project_id = ? AND consensus_status = 'pending'
            """,
            (project_id,),
        ).fetchall()

        for t in tasks:
            anns = conn.execute(
                f"""
                SELECT {user_col} AS annotator_id, {label_col} AS label, submitted_at
                FROM annotations
                WHERE task_id = ? AND qa_passed = 1
                ORDER BY id ASC
                """,
                (t["id"],),
            ).fetchall()

            if len(anns) < t["required_annotations"]:
                continue

            labels = [a["label"] for a in anns]
            if len(set(labels)) == 1:
                chosen_label = labels[0]
                conn.execute(
                    """
                    UPDATE tasks
                    SET consensus_label = ?, consensus_status = 'agreed'
                    WHERE id = ?
                    """,
                    (chosen_label, t["id"]),
                )

                is_golden = bool(t["is_golden"])
                expected_label = t["golden_label"]
                qa_passed = (not is_golden) or (chosen_label == expected_label)
                payout_inr = round(rate_inr, 2) if qa_passed else 0.0

                for a in anns:
                    conn.execute(
                        """
                        INSERT INTO completed_tasks (
                            project_id, task_id, annotator_email, clean_text,
                            human_label, is_golden, expected_label, qa_passed,
                            payout_inr, payout_status, submitted_at
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?)
                        ON CONFLICT(project_id, task_id) DO UPDATE SET
                            human_label = excluded.human_label,
                            qa_passed = excluded.qa_passed,
                            payout_inr = excluded.payout_inr
                        """,
                        (
                            project_id,
                            t["id"],
                            a["annotator_id"],
                            t["redacted_text"] or "",
                            chosen_label,
                            int(is_golden),
                            expected_label,
                            int(qa_passed),
                            payout_inr,
                            a["submitted_at"] or now,
                        ),
                    )
                agreed += 1
            else:
                conn.execute(
                    "UPDATE tasks SET consensus_status = 'needs_adjudication' WHERE id = ?",
                    (t["id"],),
                )
                disagreed += 1

    return {"agreed": agreed, "needs_adjudication": disagreed}


def compute_cohens_kappa(project_id: int) -> dict[str, float | int | None]:
    """Calculates Cohen's Kappa across all tasks with 2+ annotations."""
    with get_conn() as conn:
        has_tasks = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks'"
        ).fetchone()
        if not has_tasks:
            return {"overlap_pairs": 0, "observed_agreement": None, "cohens_kappa": None}

        ann_cols = {
            r["name"]
            for r in conn.execute("PRAGMA table_info(annotations)").fetchall()
        }
        label_col = "primary_label" if "primary_label" in ann_cols else "human_label"

        rows = conn.execute(
            f"""
            SELECT a.task_id, a.{label_col} AS label
            FROM annotations a
            JOIN tasks t ON t.id = a.task_id
            WHERE a.project_id = ? AND t.required_annotations >= 2 AND a.qa_passed = 1
            ORDER BY a.task_id, a.id
            """,
            (project_id,),
        ).fetchall()

    by_task: dict[int, list[str]] = {}
    for r in rows:
        by_task.setdefault(r["task_id"], []).append(r["label"])

    pairs = [v[:2] for v in by_task.values() if len(v) >= 2]
    n = len(pairs)
    if n == 0:
        return {"overlap_pairs": 0, "observed_agreement": None, "cohens_kappa": None}

    p_o = sum(1 for a, b in pairs if a == b) / n
    c1 = Counter(a for a, _ in pairs)
    c2 = Counter(b for _, b in pairs)
    all_labels = set(c1) | set(c2)
    p_e = sum((c1[lbl] / n) * (c2[lbl] / n) for lbl in all_labels)

    kappa = 1.0 if p_e == 1.0 else round((p_o - p_e) / (1.0 - p_e), 4)
    return {
        "overlap_pairs": n,
        "observed_agreement": round(p_o, 4),
        "cohens_kappa": kappa,
    }