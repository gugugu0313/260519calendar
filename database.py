import calendar
import json
import os
import shutil
import sqlite3
import sys
from datetime import date, timedelta
from pathlib import Path

DB_NAME = "calendar.db"


def _default_db_path() -> Path:
    # 冻结(PyInstaller)时，DB 放在 exe 同目录以持久保存数据；否则源码目录
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent / DB_NAME
    return Path(__file__).parent / DB_NAME


def _config_dir() -> Path:
    if sys.platform.startswith("win"):
        base = os.environ.get("APPDATA")
        if base:
            return Path(base) / "Calendar"
        return Path.home() / "AppData" / "Roaming" / "Calendar"
    return Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "Calendar"


def _config_path() -> Path:
    return _config_dir() / "config.json"


def _load_configured_db_path() -> Path | None:
    try:
        raw = _config_path().read_text(encoding="utf-8")
        path = json.loads(raw).get("db_path", "")
        if path:
            return Path(path)
    except Exception:
        pass
    return None


def _write_configured_db_path(path: Path):
    cfg = _config_path()
    cfg.parent.mkdir(parents=True, exist_ok=True)
    cfg.write_text(
        json.dumps({"db_path": str(path.resolve())}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


DB_PATH = (_load_configured_db_path() or _default_db_path()).resolve()


def get_db_path() -> Path:
    return DB_PATH


def set_database_dir(directory: str) -> Path:
    global DB_PATH
    target_dir = Path(os.path.expandvars(directory)).expanduser()
    target_dir.mkdir(parents=True, exist_ok=True)
    if not target_dir.is_dir():
        raise ValueError("目标路径不是文件夹")

    current = DB_PATH
    target = (target_dir / DB_NAME).resolve()
    same_path = current.resolve() == target
    if not same_path and current.exists():
        shutil.copy2(current, target)

    _write_configured_db_path(target)
    DB_PATH = target
    init_db()
    return DB_PATH


def get_conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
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
        # 安全迁移：旧库补列
        for ddl in (
            "ALTER TABLE events ADD COLUMN completed INTEGER DEFAULT 0",
            "ALTER TABLE events ADD COLUMN rrule TEXT DEFAULT ''",      # ''|weekly|monthly
            "ALTER TABLE events ADD COLUMN series_id TEXT DEFAULT ''",  # 同一周期系列共用
            "ALTER TABLE events ADD COLUMN repeat_days TEXT DEFAULT ''",
            "ALTER TABLE events ADD COLUMN subtasks TEXT DEFAULT ''",
        ):
            try:
                conn.execute(ddl)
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
            CREATE TABLE IF NOT EXISTS period_summaries (
                type     TEXT NOT NULL,
                ref_date TEXT NOT NULL,
                summary  TEXT DEFAULT '',
                PRIMARY KEY(type, ref_date)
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
        try:
            conn.execute("ALTER TABLE period_goals ADD COLUMN row INTEGER DEFAULT 0")
        except Exception:
            pass
        try:
            conn.execute("ALTER TABLE period_goals ADD COLUMN color TEXT DEFAULT ''")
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


def _parse_json(value, default):
    if not value:
        return default
    try:
        return json.loads(value)
    except Exception:
        return default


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
        "repeat":    (row["rrule"] if "rrule" in row.keys() else "") or "",
        "series_id": (row["series_id"] if "series_id" in row.keys() else "") or "",
        "repeat_days": _parse_json(row["repeat_days"] if "repeat_days" in row.keys() else "", []),
        "subtasks":    _parse_json(row["subtasks"] if "subtasks" in row.keys() else "", []),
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
                   (id, date, title, planned_start, planned_end, actual_start,
                    actual_end, completed, rrule, series_id, repeat_days, subtasks)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    ev["id"],
                    date,
                    ev["title"],
                    ev["ps"],
                    ev["pe"],
                    ev["as"],
                    ev.get("ae") or None,
                    1 if ev.get("completed") else 0,
                    ev.get("repeat") or "",
                    ev.get("series_id") or "",
                    json.dumps(ev.get("repeat_days") or [], ensure_ascii=False),
                    json.dumps(ev.get("subtasks") or [], ensure_ascii=False),
                ),
            )
        conn.commit()


def _days_in_month(y: int, m: int) -> int:
    return calendar.monthrange(y, m)[1]


def create_series(series_id: str, title: str, ps: str, pe: str,
                   rrule: str, from_date: str, repeat_days=None,
                   subtasks=None) -> dict:
    """从 from_date 之后到一年内，按 rrule 预生成独立事件行（共用 series_id）。

    from_date 当天那条由前端 saveDay 单独存，这里只生成之后的实例，避免重复。
    """
    y, m, d = map(int, from_date.split("-"))
    base = date(y, m, d)
    horizon = base + timedelta(days=365)
    dates: list[date] = []
    if rrule == "weekly":
        days = sorted({int(x) for x in (repeat_days or [base.weekday()]) if 0 <= int(x) <= 6})
        if not days:
            days = [base.weekday()]
        cur = base + timedelta(days=1)
        while cur <= horizon:
            if cur.weekday() in days:
                dates.append(cur)
            cur += timedelta(days=1)
    elif rrule == "monthly":
        ny, nm = base.year, base.month
        for _ in range(12):
            nm += 1
            if nm > 12:
                nm, ny = 1, ny + 1
            cur = date(ny, nm, min(base.day, _days_in_month(ny, nm)))
            if cur > horizon:
                break
            dates.append(cur)
    else:
        return {"count": 0}

    with get_conn() as conn:
        for i, dt in enumerate(dates):
            conn.execute(
                """INSERT OR REPLACE INTO events
                   (id, date, title, planned_start, planned_end, actual_start,
                    actual_end, completed, rrule, series_id, repeat_days, subtasks)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)""",
                (f"{series_id}_{i}", dt.isoformat(), title, ps, pe, ps, pe,
                 rrule, series_id,
                 json.dumps(repeat_days or [], ensure_ascii=False),
                 json.dumps(subtasks or [], ensure_ascii=False)),
            )
        conn.commit()
    return {"count": len(dates)}


def delete_series(series_id: str):
    with get_conn() as conn:
        conn.execute("DELETE FROM events WHERE series_id=?", (series_id,))
        conn.commit()


def delete_series_from(series_id: str, from_date: str):
    with get_conn() as conn:
        conn.execute(
            "DELETE FROM events WHERE series_id=? AND date>=?",
            (series_id, from_date),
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


def get_period_summary(type_: str, ref_date: str) -> dict:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT summary FROM period_summaries WHERE type=? AND ref_date=?",
            (type_, ref_date),
        ).fetchone()
    return {"summary": row["summary"]} if row else {"summary": ""}


def put_period_summary(type_: str, ref_date: str, summary: str):
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO period_summaries(type,ref_date,summary) VALUES(?,?,?) "
            "ON CONFLICT(type,ref_date) DO UPDATE SET summary=excluded.summary",
            (type_, ref_date, summary),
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
            "row":       r["row"] if "row" in r.keys() and r["row"] is not None else 0,
            "color":     r["color"] if "color" in r.keys() and r["color"] is not None else "",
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
                "INSERT OR REPLACE INTO period_goals(id,type,ref_date,title,completed,start_day,end_day,row,color) "
                "VALUES(?,?,?,?,?,?,?,?,?)",
                (
                    g["id"],
                    type_,
                    ref_date,
                    g["title"],
                    1 if g.get("completed") else 0,
                    int(g.get("start_day", 0) or 0),
                    int(g.get("end_day", 0) or 0),
                    int(g.get("row", 0) or 0),
                    g.get("color") or "",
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
