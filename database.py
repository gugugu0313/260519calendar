import sqlite3
import sys
from pathlib import Path

# 冻结(PyInstaller)时，DB 放在 exe 同目录以持久保存数据；否则源码目录
if getattr(sys, "frozen", False):
    DB_PATH = Path(sys.executable).parent / "calendar.db"
else:
    DB_PATH = Path(__file__).parent / "calendar.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_conn() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS events (
                id            TEXT PRIMARY KEY,
                date          TEXT NOT NULL,
                title         TEXT NOT NULL,
                planned_start TEXT NOT NULL,
                planned_end   TEXT NOT NULL,
                actual_start  TEXT NOT NULL,
                actual_end    TEXT,
                completed     INTEGER DEFAULT 0,
                created_at    TEXT DEFAULT (datetime('now'))
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_events_date ON events(date)"
        )
        # 安全迁移：旧库加 completed 列
        try:
            conn.execute("ALTER TABLE events ADD COLUMN completed INTEGER DEFAULT 0")
        except Exception:
            pass

        conn.execute("""
            CREATE TABLE IF NOT EXISTS day_notes (
                date    TEXT PRIMARY KEY,
                plan    TEXT DEFAULT '',
                summary TEXT DEFAULT ''
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS period_goals (
                id         TEXT PRIMARY KEY,
                type       TEXT NOT NULL,
                ref_date   TEXT NOT NULL,
                title      TEXT NOT NULL,
                completed  INTEGER DEFAULT 0,
                start_day  INTEGER DEFAULT 0,
                end_day    INTEGER DEFAULT 0,
                created_at TEXT DEFAULT (datetime('now'))
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_goals_ref ON period_goals(type, ref_date)"
        )
        # 安全迁移：旧库加跨天列
        for col in ("start_day", "end_day"):
            try:
                conn.execute(f"ALTER TABLE period_goals ADD COLUMN {col} INTEGER DEFAULT 0")
            except Exception:
                pass

        conn.execute("""
            CREATE TABLE IF NOT EXISTS day_checklist (
                id         TEXT PRIMARY KEY,
                date       TEXT NOT NULL,
                title      TEXT NOT NULL,
                completed  INTEGER DEFAULT 0,
                sort_order INTEGER DEFAULT 0
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_checklist_date ON day_checklist(date)"
        )

        conn.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
        """)

        conn.commit()


def _row_to_event(row: sqlite3.Row) -> dict:
    return {
        "id":        row["id"],
        "date":      row["date"],
        "title":     row["title"],
        "ps":        row["planned_start"],
        "pe":        row["planned_end"],
        "as":        row["actual_start"],
        "ae":        row["actual_end"] or "",
        "completed": bool(row["completed"]),
    }


def get_events(date: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM events WHERE date=? ORDER BY planned_start",
            (date,),
        ).fetchall()
    return [_row_to_event(r) for r in rows]


def get_range(start: str, end: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM events WHERE date BETWEEN ? AND ? ORDER BY date, planned_start",
            (start, end),
        ).fetchall()
    return [_row_to_event(r) for r in rows]


def replace_day(date: str, events: list[dict]):
    with get_conn() as conn:
        conn.execute("DELETE FROM events WHERE date=?", (date,))
        for ev in events:
            conn.execute(
                """INSERT INTO events
                   (id, date, title, planned_start, planned_end, actual_start, actual_end, completed)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    ev["id"],
                    date,
                    ev["title"],
                    ev["ps"],
                    ev["pe"],
                    ev["as"],
                    ev.get("ae") or None,
                    1 if ev.get("completed") else 0,
                ),
            )
        conn.commit()


# ── Day notes ────────────────────────────────────────────────────────────────

def get_note(date: str) -> dict:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT plan, summary FROM day_notes WHERE date=?", (date,)
        ).fetchone()
    return {"plan": row["plan"], "summary": row["summary"]} if row else {"plan": "", "summary": ""}


def put_note(date: str, plan: str, summary: str):
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO day_notes(date,plan,summary) VALUES(?,?,?) "
            "ON CONFLICT(date) DO UPDATE SET plan=excluded.plan, summary=excluded.summary",
            (date, plan, summary),
        )
        conn.commit()


# ── Period goals ──────────────────────────────────────────────────────────────

def get_goals(type_: str, ref_date: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM period_goals WHERE type=? AND ref_date=? ORDER BY created_at",
            (type_, ref_date),
        ).fetchall()
    return [
        {
            "id":        r["id"],
            "title":     r["title"],
            "completed": bool(r["completed"]),
            "start_day": r["start_day"] if r["start_day"] is not None else 0,
            "end_day":   r["end_day"] if r["end_day"] is not None else 0,
        }
        for r in rows
    ]


def replace_goals(type_: str, ref_date: str, goals: list[dict]):
    with get_conn() as conn:
        conn.execute(
            "DELETE FROM period_goals WHERE type=? AND ref_date=?", (type_, ref_date)
        )
        for g in goals:
            conn.execute(
                "INSERT OR REPLACE INTO period_goals(id,type,ref_date,title,completed,start_day,end_day) "
                "VALUES(?,?,?,?,?,?,?)",
                (
                    g["id"],
                    type_,
                    ref_date,
                    g["title"],
                    1 if g.get("completed") else 0,
                    int(g.get("start_day", 0) or 0),
                    int(g.get("end_day", 0) or 0),
                ),
            )
        conn.commit()


# ── Day checklist ─────────────────────────────────────────────────────────────

def get_checklist(date: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM day_checklist WHERE date=? ORDER BY sort_order, rowid",
            (date,),
        ).fetchall()
    return [{"id": r["id"], "date": r["date"], "title": r["title"], "completed": bool(r["completed"])} for r in rows]


def get_checklist_range(start: str, end: str) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM day_checklist WHERE date BETWEEN ? AND ? ORDER BY date, sort_order, rowid",
            (start, end),
        ).fetchall()
    return [{"id": r["id"], "date": r["date"], "title": r["title"], "completed": bool(r["completed"])} for r in rows]


def replace_checklist(date: str, items: list[dict]):
    with get_conn() as conn:
        conn.execute("DELETE FROM day_checklist WHERE date=?", (date,))
        for i, item in enumerate(items):
            conn.execute(
                "INSERT INTO day_checklist(id,date,title,completed,sort_order) VALUES(?,?,?,?,?)",
                (item["id"], date, item["title"], 1 if item.get("completed") else 0, i),
            )
        conn.commit()


# ── Settings ──────────────────────────────────────────────────────────────────

def get_setting(key: str, default_: str) -> str:
    with get_conn() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default_


def put_setting(key: str, value: str):
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, value),
        )
        conn.commit()
