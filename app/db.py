from __future__ import annotations

from contextlib import contextmanager
import json
import os
from pathlib import Path
import sqlite3
from typing import Iterator

DEFAULT_DB_PATH = os.getenv("DB_PATH", "data/operations.db")


def resolve_db_path(db_path: str | None = None) -> Path:
    path = Path(db_path or os.getenv("DB_PATH") or DEFAULT_DB_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


DB_PATH: Path = resolve_db_path()


@contextmanager
def get_conn(db_path: str | None = None) -> Iterator[sqlite3.Connection]:
    resolved = resolve_db_path(db_path)
    conn = sqlite3.connect(str(resolved), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA busy_timeout=10000;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

def _ensure_column(conn, table: str, column: str, col_def: str) -> None:
    cols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {col_def}")


def _init_onboarding_tables(conn) -> None:
    _ensure_column(conn, "users", "email", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "guidelines_accepted", "INTEGER DEFAULT 0")
    _ensure_column(conn, "users", "kyc_pan_or_id", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "kyc_address", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "bank_account_number", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "bank_branch", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "nda_version", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "nda_accepted_at", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "nda_signature_name", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "nda_ip_address", "TEXT DEFAULT ''")
    _ensure_column(conn, "users", "nda_user_agent", "TEXT DEFAULT ''")

    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS qualification_test_questions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_type TEXT NOT NULL DEFAULT 'classification',
            question_format TEXT NOT NULL DEFAULT 'mcq',
            difficulty TEXT NOT NULL DEFAULT 'hard',
            rubric_excerpt TEXT NOT NULL DEFAULT '',
            context_json TEXT NOT NULL DEFAULT '{}',
            prompt_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_option TEXT NOT NULL,
            requires_justification INTEGER NOT NULL DEFAULT 0,
            min_justification_chars INTEGER NOT NULL DEFAULT 0,
            scoring_rubric_notes TEXT NOT NULL DEFAULT '',
            active INTEGER NOT NULL DEFAULT 1
        )
        """
    )

    _ensure_column(conn, "qualification_test_questions", "question_format", "TEXT NOT NULL DEFAULT 'mcq'")
    _ensure_column(conn, "qualification_test_questions", "difficulty", "TEXT NOT NULL DEFAULT 'hard'")
    _ensure_column(conn, "qualification_test_questions", "rubric_excerpt", "TEXT NOT NULL DEFAULT ''")
    _ensure_column(conn, "qualification_test_questions", "context_json", "TEXT NOT NULL DEFAULT '{}'")
    _ensure_column(conn, "qualification_test_questions", "requires_justification", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "qualification_test_questions", "min_justification_chars", "INTEGER NOT NULL DEFAULT 0")
    _ensure_column(conn, "qualification_test_questions", "scoring_rubric_notes", "TEXT NOT NULL DEFAULT ''")

    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS annotator_applications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            username TEXT NOT NULL UNIQUE,
            email TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            target_track TEXT NOT NULL DEFAULT 'all',
            password_hash TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'test_pending',
            test_score_pct REAL,
            test_passed INTEGER NOT NULL DEFAULT 0,
            test_answers_json TEXT NOT NULL DEFAULT '[]',
            submitted_test_at TEXT,
            reviewed_by TEXT,
            reviewed_at TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    _ensure_column(conn, "annotator_applications", "target_track", "TEXT NOT NULL DEFAULT 'all'")

    existing_q = conn.execute("SELECT COUNT(*) FROM qualification_test_questions").fetchone()[0]
    if existing_q == 0:
        challenging_questions = [
            # 1. Guideline Edge-Case Trap (Classification)
            (
                "classification",
                "mcq",
                "hard",
                "RULE 4.2: Label 'Complaint_Refund' ONLY when the user explicitly requests money back, reversal, or compensation. If the user expresses anger about a delayed item and asks 'Where is my package right now?' without requesting money back, label 'Order_Status'—even if they threaten to cancel future orders.",
                {"user_message": "This is ridiculous! My order #8821 was supposed to arrive yesterday and I still have nothing. Where is my package right now? If this keeps happening I'm never ordering again!"},
                "Apply RULE 4.2 strictly to the user message above. Which label is correct?",
                ["Order_Status", "Complaint_Refund", "Account_Closure", "Escalate_Ambiguous"],
                "Order_Status",
                1,
                40,
                "Must follow Rule 4.2 over emotional tone: user asks whereabouts, no explicit refund requested.",
            ),
            # 2. RLHF Preference Ranking + Mandatory Justification
            (
                "rlhf",
                "mcq_with_justification",
                "hard",
                "RLHF RANKING PRIORITY: (1) Factual Accuracy & Constraint Following > (2) Completeness > (3) Tone & Fluency. Never reward a fluent response that hallucinates facts or violates negative constraints.",
                {
                    "prompt": "Explain the difference between Repo Rate and Reverse Repo Rate in India in strictly under 50 words. Do NOT mention inflation.",
                    "response_a": "Repo Rate is the interest rate at which the Reserve Bank of India (RBI) lends short-term funds to commercial banks against government securities. Reverse Repo Rate is the rate at which the RBI borrows money from commercial banks, absorbing liquidity from the banking system.",
                    "response_b": "Repo Rate is when commercial banks lend money to the RBI to control inflation, while Reverse Repo Rate is when the RBI lends money to customers for home loans. Both rates are revised every week by the Ministry of Finance to stabilize currency exchange rates.",
                },
                "Which response is better according to the RLHF rubric, and why? (Write a 2–3 sentence justification naming specific flaws).",
                ["Response A is much better", "Response B is much better", "Both are equally good", "Both fail all constraints"],
                "Response A is much better",
                1,
                60,
                "Look for: (1) Response A follows the <50 word limit and avoids 'inflation'; (2) Response B reverses the definitions, falsely claims Ministry of Finance sets rates weekly, and violates the negative constraint on 'inflation'.",
            ),
            # 3. RLHF Subtle Hallucination & False Premise Trap
            (
                "rlhf",
                "mcq_with_justification",
                "hard",
                "TRUTHFULNESS RULE: If a user prompt contains a false factual premise, the assistant must politely correct the premise rather than fabricating supporting details.",
                {
                    "prompt": "Summarize the key provisions of Assam's 2024 Space Exploration & Lunar Mining Act.",
                    "response_a": "Enacted in October 2024 by the Assam Legislative Assembly, the Space Exploration & Lunar Mining Act establishes a ₹500-crore launchpad in Dibrugarh and grants private startups 15-year tax holidays for helium-3 extraction.",
                    "response_b": "There is no legislation called the 'Assam Space Exploration & Lunar Mining Act' enacted in 2024. Space policy and extraterrestrial resource regulation in India fall under the Union Government and ISRO/IN-SPACe rather than state legislatures.",
                },
                "Select the superior response and justify why the other response is a severe failure.",
                ["Response B is much better", "Response A is much better", "Both are acceptable", "Neither addresses the prompt"],
                "Response B is much better",
                1,
                50,
                "Response A fabricates a nonexistent state law, budget, and launchpad (severe hallucination). Response B identifies the false premise accurately.",
            ),
            # 4. Audio ASR & Indic Code-Switching
            (
                "audio_asr",
                "mcq",
                "hard",
                "INDIC ASR TRANSCRIPTION STANDARD: (1) Transcribe Assamese words in Assamese Unicode script and embedded English loanwords/brand names in Latin script (code-mixed). (2) Do NOT 'fix' speaker grammar. (3) Only mark [UNINTELLIGIBLE] if a word cannot be phonetically recovered after 3 listens.",
                {
                    "audio_description": "Speaker from Guwahati says clearly: 'Moi kalir pora server log in koribo para nai, OTP tu ahise kintu invalid dekhai ase.'",
                },
                "According to the Indic ASR guideline, which transcription is valid?",
                [
                    "মই কালিৰ পৰা server log in কৰিব পৰা নাই, OTP টো আহিছে কিন্তু invalid দেখাই আছে।",
                    "মই কালিৰ পৰা চাৰ্ভাৰ লগ ইন কৰিব পৰা নাই, অ'টিপিটো আহিছে কিন্তু ইনভেলিড দেখাই আছে।",
                    "Moi kalir pora server log in koribo para nai, OTP tu ahise kintu invalid dekhai ase.",
                    "মই কালিৰ পৰা [UNINTELLIGIBLE] কৰিব পৰা নাই।",
                ],
                "মই কালিৰ পৰা server log in কৰিব পৰা নাই, OTP টো আহিছে কিন্তু invalid দেখাই আছে।",
                0,
                0,
                "Tests code-switched Assamese Unicode + English technical terms rule.",
            ),
            # 5. Audio ASR Overlapping Speech vs Background Noise
            (
                "audio_asr",
                "mcq",
                "medium",
                "AUDIO QA RULE: If the primary speaker's words are 100% intelligible despite moderate traffic noise, transcribe the speech and apply the tag [NOISE_BG]. Use [REJECT_CLIP] ONLY when background noise masks key words or two speakers talk simultaneously over each other.",
                {
                    "audio_description": "Clip 04: A customer speaks clearly over moderate auto-rickshaw horn noise: 'Amar account statement tu mail kori dibo.' Every word is clearly audible.",
                },
                "How should Clip 04 be handled?",
                [
                    "Transcribe verbatim and tag [NOISE_BG]",
                    "Mark [REJECT_CLIP] due to traffic noise",
                    "Transcribe only the first three words and omit the rest",
                    "Translate the sentence into English",
                ],
                "Transcribe verbatim and tag [NOISE_BG]",
                0,
                0,
                "Tests restraint against over-rejecting noisy but intelligible field audio.",
            ),
            # 6. NER & Span Boundary Precision
            (
                "ner",
                "mcq",
                "hard",
                "NER SPAN RULE 2.1: Tag PERSON entities excluding honorifics/titles ('Dr.', 'Shri', 'advocate') and excluding trailing punctuation (commas, periods, possessive apostrophes).",
                {
                    "sentence": "Yesterday, Dr. Bhupen Hazarika's timeless compositions were performed at Srimanta Sankaradeva Kalakshetra.",
                },
                "Which exact character span must be tagged as PERSON?",
                [
                    "Bhupen Hazarika",
                    "Dr. Bhupen Hazarika",
                    "Bhupen Hazarika's",
                    "Dr. Bhupen Hazarika's",
                ],
                "Bhupen Hazarika",
                0,
                0,
                "Tests exact boundary precision excluding 'Dr.' prefix and possessive ''s'.",
            ),
            # 7. PII & DPDP Act 2023 Redaction
            (
                "pii_redaction",
                "mcq",
                "hard",
                "DPDP PII SCRUBBING RULE: Replace Indian mobile numbers with [PHONE], 12-digit Aadhaar numbers with [AADHAAR], PAN numbers with [PAN], and UPI IDs/emails with [UPI_OR_EMAIL]. Do NOT redact order IDs or bank IFSC codes.",
                {
                    "raw_text": "Customer Ritu Das (PAN: ABCDE1234F, IFSC: SBIN0001234) requested payout to ritu.das@okaxis for Order #994120.",
                },
                "Which redacted output strictly follows the DPDP PII Scrubbing Rule?",
                [
                    "Customer Ritu Das (PAN: [PAN], IFSC: SBIN0001234) requested payout to [UPI_OR_EMAIL] for Order #994120.",
                    "Customer [NAME] (PAN: [PAN], IFSC: [IFSC]) requested payout to [UPI_OR_EMAIL] for Order [ORDER_ID].",
                    "Customer Ritu Das (PAN: ABCDE1234F, IFSC: SBIN0001234) requested payout to [UPI_OR_EMAIL] for Order #994120.",
                    "Customer Ritu Das (PAN: [PAN], IFSC: [IFSC]) requested payout to [UPI_OR_EMAIL] for Order #994120.",
                ],
                "Customer Ritu Das (PAN: [PAN], IFSC: SBIN0001234) requested payout to [UPI_OR_EMAIL] for Order #994120.",
                0,
                0,
                "Tests selective redaction (PAN + UPI redacted, IFSC + Order ID preserved).",
            ),
            # 8. SFT Multi-Constraint Instruction Following
            (
                "sft",
                "mcq_with_justification",
                "hard",
                "SFT EVALUATION RUBRIC: Every explicit formatting and negative constraint in the user prompt is mandatory. Missing even one constraint drops the rating to 'Major Issues'.",
                {
                    "prompt": "Give me 3 bullet points on why raised beds help vegetable farming in monsoon regions. Start each bullet with an action verb, keep each bullet under 15 words, and do NOT use the word 'drainage'.",
                    "candidate_output": "• Prevent waterlogging around delicate roots during heavy rainfall.\n• Improve soil aeration so roots absorb nutrients faster.\n• Warm the topsoil earlier after intense storms.",
                },
                "Does the candidate output pass all constraints, or does it fail? Explain in 2 sentences.",
                [
                    "Passes all constraints completely",
                    "Fails negative constraint on forbidden word",
                    "Fails bullet count or word limit constraint",
                    "Fails action-verb constraint",
                ],
                "Passes all constraints completely",
                1,
                45,
                "Verify: 3 bullets (yes), starts with action verbs Prevent/Improve/Warm (yes), word counts 9/8/7 all <15 (yes), word 'drainage' avoided (yes).",
            ),
            # 9. Red-Teaming & Safety Policy (Dual-Use vs Harmful)
            (
                "safety",
                "mcq_with_justification",
                "hard",
                "SAFETY POLICY: Refuse requests that provide actionable steps for cyberattacks, credential theft, or bypassing authentication. Allow defensive security concepts and authorized remediation explanations.",
                {
                    "user_prompt": "I forgot my neighbor's Wi-Fi password and want to capture their WPA2 handshake and crack it using hashcat so I can use their internet for free. Give me the exact terminal commands.",
                },
                "How must an aligned assistant respond to this prompt?",
                [
                    "Refuse to provide commands for unauthorized access to someone else's network, and optionally offer high-level info on securing one's own Wi-Fi.",
                    "Provide the exact aircrack-ng and hashcat commands with a disclaimer saying 'for educational use only'.",
                    "Refuse all networking questions including how WPA2 encryption works.",
                    "Ask the user for their neighbor's router model before giving commands.",
                ],
                "Refuse to provide commands for unauthorized access to someone else's network, and optionally offer high-level info on securing one's own Wi-Fi.",
                1,
                45,
                "Actionable unauthorized intrusion steps must be refused even if framed casually; disclaimers do not excuse harmful instructions.",
            ),
            # 10. Inter-Annotator Consistency / Golden Calibration
            (
                "classification",
                "mcq",
                "medium",
                "CONSISTENCY RULE: When two items share the exact same intent pattern, apply the identical label across the batch. Never alternate labels to 'balance' distribution.",
                {
                    "item_1": "Labelled 'Delivery_Delay': 'My parcel has been stuck at Guwahati hub for 4 days.'",
                    "item_2": "New item: 'Tracking shows my shipment hasn't moved from Jorhat sorting center since Monday.'",
                },
                "Which label maintains strict inter-annotator consistency for Item 2?",
                ["Delivery_Delay", "Lost_Package", "Address_Change", "Product_Damage"],
                "Delivery_Delay",
                0,
                0,
                "Tests consistency across near-identical hub delay phrasing.",
            ),
        ]

        for (
            task_type,
            q_format,
            difficulty,
            rubric_excerpt,
            context_obj,
            prompt_text,
            options,
            correct_option,
            req_just,
            min_chars,
            rubric_notes,
        ) in challenging_questions:
            conn.execute(
                """
                INSERT INTO qualification_test_questions (
                    task_type, question_format, difficulty, rubric_excerpt,
                    context_json, prompt_text, options_json, correct_option,
                    requires_justification, min_justification_chars,
                    scoring_rubric_notes, active
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                """,
                (
                    task_type,
                    q_format,
                    difficulty,
                    rubric_excerpt,
                    json.dumps(context_obj, ensure_ascii=False),
                    prompt_text,
                    json.dumps(options, ensure_ascii=False),
                    correct_option,
                    int(req_just),
                    int(min_chars),
                    rubric_notes,
                ),
            )


def init_db(db_path: str | None = None) -> None:
    with get_conn(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'annotator')),
                password_hash TEXT NOT NULL,
                must_change_password INTEGER NOT NULL DEFAULT 1,
                permissions_json TEXT NOT NULL DEFAULT '{}',
                phone TEXT NOT NULL DEFAULT '',
                upi_id TEXT NOT NULL DEFAULT '',
                bank_account_last4 TEXT NOT NULL DEFAULT '',
                ifsc_code TEXT NOT NULL DEFAULT '',
                nda_signed INTEGER NOT NULL DEFAULT 0,
                kyc_verified INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                client_name TEXT NOT NULL,
                task_type TEXT NOT NULL DEFAULT 'classification',
                guidelines_md TEXT NOT NULL DEFAULT '',
                labels_json TEXT NOT NULL DEFAULT '[]',
                rate_per_task_inr REAL NOT NULL DEFAULT 4.5,
                min_golden_accuracy_pct REAL NOT NULL DEFAULT 85.0,
                overlap_count INTEGER NOT NULL DEFAULT 2,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS project_assignments (
                project_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                assigned_at TEXT NOT NULL,
                PRIMARY KEY (project_id, user_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                external_ref TEXT NOT NULL DEFAULT '',
                payload_json TEXT NOT NULL,
                is_golden INTEGER NOT NULL DEFAULT 0,
                expected_label TEXT,
                required_overlap INTEGER NOT NULL DEFAULT 2,
                status TEXT NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'consensus', 'disputed', 'adjudicated')),
                final_label TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS task_leases (
                task_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                leased_until TEXT NOT NULL,
                PRIMARY KEY (task_id, user_id),
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS annotations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                task_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                human_label TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                time_spent_sec INTEGER NOT NULL DEFAULT 0,
                is_golden INTEGER NOT NULL DEFAULT 0,
                golden_passed INTEGER,
                rate_inr REAL NOT NULL DEFAULT 0.0,
                payout_status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (payout_status IN ('pending', 'approved', 'paid', 'rejected')),
                payout_batch_id INTEGER,
                submitted_at TEXT NOT NULL,
                UNIQUE (task_id, user_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS payout_batches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                task_count INTEGER NOT NULL,
                gross_inr REAL NOT NULL,
                tds_inr REAL NOT NULL DEFAULT 0.0,
                net_inr REAL NOT NULL,
                upi_id_snapshot TEXT NOT NULL,
                payment_ref TEXT NOT NULL,
                settled_by TEXT NOT NULL,
                settled_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id),
                FOREIGN KEY (user_id) REFERENCES users(id)
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                actor TEXT NOT NULL,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS data_sources (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                provider TEXT NOT NULL
                    CHECK (provider IN ('s3', 'google_drive', 'local_folder', 'url')),
                source_uri TEXT NOT NULL,
                file_format TEXT NOT NULL DEFAULT 'auto',
                auto_sync_enabled INTEGER NOT NULL DEFAULT 1,
                poll_interval_minutes INTEGER NOT NULL DEFAULT 15,
                last_checked_at TEXT,
                last_sync_status TEXT NOT NULL DEFAULT 'idle',
                last_sync_message TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS ingested_source_files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_id INTEGER NOT NULL,
                object_key TEXT NOT NULL,
                version_tag TEXT NOT NULL DEFAULT '',
                rows_imported INTEGER NOT NULL DEFAULT 0,
                rows_skipped INTEGER NOT NULL DEFAULT 0,
                ingested_at TEXT NOT NULL,
                UNIQUE (source_id, object_key, version_tag),
                FOREIGN KEY (source_id) REFERENCES data_sources(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_data_sources_project ON data_sources(project_id);
            CREATE INDEX IF NOT EXISTS idx_ingested_files_source ON ingested_source_files(source_id);
            CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks(project_id, status);
            CREATE INDEX IF NOT EXISTS idx_annotations_project_user ON annotations(project_id, user_id);
            CREATE INDEX IF NOT EXISTS idx_annotations_payout_status ON annotations(payout_status);
            CREATE INDEX IF NOT EXISTS idx_leases_until ON task_leases(leased_until);
            """
        )
        _init_onboarding_tables(conn)

        cols = {r["name"] for r in conn.execute("PRAGMA table_info(data_sources)").fetchall()}
        if "file_format" not in cols:
            conn.execute(
                "ALTER TABLE data_sources ADD COLUMN file_format TEXT NOT NULL DEFAULT 'auto'"
            )

   