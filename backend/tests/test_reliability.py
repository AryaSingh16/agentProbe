"""
Reliability hardening tests for AgentProbe.
Covers stale matrix job recovery on startup, duplicate cleanup before unique index,
race-safe active matrix job creation, bounded caches, and SQLite WAL / busy_timeout.
"""
import asyncio
import datetime
import json
import sqlite3
import threading
import time
from pathlib import Path

from sqlalchemy import text

from app.db import DatabaseManager, MatrixJobRecord, db_manager


def _make_job(job_id: str, status: str) -> MatrixJobRecord:
    return MatrixJobRecord(
        id=job_id,
        status=status,
        config_json=json.dumps({"scenarios": ["bad_deploy"]}),
        created_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    )


# --- Issue 2.1: Mark stale pending/running matrix jobs as failed on startup ---

def test_lifespan_marks_stale_matrix_jobs_failed():
    from app.main import app, lifespan

    db_manager.save_matrix_job(_make_job("stale_pending_1", "pending"))
    db_manager.save_matrix_job(_make_job("stale_running_1", "running"))
    db_manager.save_matrix_job(_make_job("done_job_1", "completed"))

    async def _boot():
        async with lifespan(app):
            pass

    asyncio.run(_boot())

    j_pending = db_manager.get_matrix_job("stale_pending_1")
    j_running = db_manager.get_matrix_job("stale_running_1")
    j_done = db_manager.get_matrix_job("done_job_1")

    assert j_pending is not None and j_pending.status == "failed" and j_pending.completed_at is not None
    assert j_running is not None and j_running.status == "failed" and j_running.completed_at is not None
    assert j_done is not None and j_done.status == "completed"
