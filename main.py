import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.staticfiles import StaticFiles

import database as db


def _static_dir() -> str:
    """冻结(PyInstaller)时取 _MEIPASS/static，否则源码目录的 static。"""
    if getattr(sys, "frozen", False):
        return str(Path(sys._MEIPASS) / "static")
    return str(Path(__file__).parent / "static")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield


app = FastAPI(lifespan=lifespan)


# ── Events ────────────────────────────────────────────────────────────────────

@app.get("/api/events")
async def get_events(
    date: str | None = None,
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
):
    if date:
        return db.get_events(date)
    if from_date and to_date:
        return db.get_range(from_date, to_date)
    return []


@app.put("/api/events/{date}")
async def put_day_events(date: str, request: Request):
    events = await request.json()
    db.replace_day(date, events)
    return {"ok": True}


# ── Recurring series（周/月周期性计划）─────────────────────────────────────────

@app.post("/api/series")
async def post_series(request: Request):
    b = await request.json()
    return db.create_series(
        b["series_id"], b["title"], b["ps"], b["pe"], b["repeat"], b["from"],
        b.get("repeat_days") or [], b.get("subtasks") or [],
    )


@app.delete("/api/series/{series_id}")
async def delete_series(series_id: str):
    db.delete_series(series_id)
    return {"ok": True}


@app.delete("/api/series/{series_id}/from/{from_date}")
async def delete_series_from(series_id: str, from_date: str):
    db.delete_series_from(series_id, from_date)
    return {"ok": True}


# ── Day notes ─────────────────────────────────────────────────────────────────

@app.get("/api/notes/{date}")
async def get_note(date: str):
    return db.get_note(date)


@app.put("/api/notes/{date}")
async def put_note(date: str, request: Request):
    body = await request.json()
    db.put_note(date, body.get("plan", ""), body.get("summary", ""))
    return {"ok": True}


# ── Period goals ──────────────────────────────────────────────────────────────


@app.get("/api/period-summary/{type}/{ref_date}")
async def get_period_summary(type: str, ref_date: str):
    if type not in {"week", "month"}:
        raise HTTPException(status_code=400, detail="invalid summary type")
    return db.get_period_summary(type, ref_date)


@app.put("/api/period-summary/{type}/{ref_date}")
async def put_period_summary(type: str, ref_date: str, request: Request):
    if type not in {"week", "month"}:
        raise HTTPException(status_code=400, detail="invalid summary type")
    body = await request.json()
    db.put_period_summary(type, ref_date, body.get("summary", ""))
    return {"ok": True}

@app.get("/api/goals")
async def get_goals(type: str, ref_date: str):
    return db.get_goals(type, ref_date)


@app.put("/api/goals/{type}/{ref_date}")
async def put_goals(type: str, ref_date: str, request: Request):
    goals = await request.json()
    db.replace_goals(type, ref_date, goals)
    return {"ok": True}


# ── Day checklist ─────────────────────────────────────────────────────────────

@app.get("/api/checklist")
async def get_checklist(
    date: str | None = None,
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
):
    if date:
        return db.get_checklist(date)
    if from_date and to_date:
        return db.get_checklist_range(from_date, to_date)
    return []


@app.put("/api/checklist/{date}")
async def put_checklist(date: str, request: Request):
    items = await request.json()
    db.replace_checklist(date, items)
    return {"ok": True}


# ── Settings ──────────────────────────────────────────────────────────────────

@app.get("/api/settings")
async def get_settings():
    return {
        "font_size":      int(db.get_setting("font_size", "15")),
        "task_font_size": int(db.get_setting("task_font_size", "14")),
        "start_hour":     int(db.get_setting("start_hour", "8")),
    }


@app.put("/api/settings")
async def put_settings(request: Request):
    body = await request.json()
    if "font_size" in body:
        db.put_setting("font_size", str(int(body["font_size"])))
    if "task_font_size" in body:
        db.put_setting("task_font_size", str(int(body["task_font_size"])))
    if "start_hour" in body:
        db.put_setting("start_hour", str(int(body["start_hour"])))
    return {"ok": True}


# ── Database location ─────────────────────────────────────────────────────────

@app.get("/api/database-path")
async def get_database_path():
    path = db.get_db_path()
    return {"path": str(path), "directory": str(path.parent)}


@app.put("/api/database-path")
async def put_database_path(request: Request):
    body = await request.json()
    directory = (body.get("directory") or "").strip()
    if not directory:
        raise HTTPException(status_code=400, detail="缺少数据库保存文件夹")
    try:
        path = db.set_database_dir(directory)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "path": str(path), "directory": str(path.parent)}


# ── Static files（放在 API 之后，避免路由冲突）────────────────────────────────

app.mount("/", StaticFiles(directory=_static_dir(), html=True), name="static")
