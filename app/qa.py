from collections import Counter
from app.db import get_conn


def resolve_task_consensus(project_id: int) -> dict[str, int]:
    """Resolves single-annotator and 2-annotator overlap tasks."""
    agreed = 0
    disagreed = 0

    with get_conn() as conn:
        tasks = conn.execute(
            """
            SELECT id, is_golden, golden_label, required_annotations
            FROM tasks
            WHERE project_id = ? AND consensus_status = 'pending'
            """,
            (project_id,),
        ).fetchall()

        for t in tasks:
            anns = conn.execute(
                """
                SELECT annotator_email, human_label
                FROM annotations
                WHERE task_id = ? AND qa_passed = 1
                """,
                (t["id"],),
            ).fetchall()

            if len(anns) < t["required_annotations"]:
                continue

            labels = [a["human_label"] for a in anns]
            if len(set(labels)) == 1:
                conn.execute(
                    """
                    UPDATE tasks
                    SET consensus_label = ?, consensus_status = 'agreed'
                    WHERE id = ?
                    """,
                    (labels[0], t["id"]),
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
        rows = conn.execute(
            """
            SELECT a.task_id, a.human_label
            FROM annotations a
            JOIN tasks t ON t.id = a.task_id
            WHERE a.project_id = ? AND t.required_annotations >= 2 AND a.qa_passed = 1
            ORDER BY a.task_id, a.id
            """,
            (project_id,),
        ).fetchall()

    by_task: dict[int, list[str]] = {}
    for r in rows:
        by_task.setdefault(r["task_id"], []).append(r["human_label"])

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