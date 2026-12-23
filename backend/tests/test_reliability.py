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

    async def _boot():
        async with lifespan(app):
            pass

    db_manager.save_matrix_job(_make_job("done_job_1", "completed"))

    # Stale pending job
    db_manager.save_matrix_job(_make_job("stale_pending_1", "pending"))
    asyncio.run(_boot())
    j_pending = db_manager.get_matrix_job("stale_pending_1")
    assert j_pending is not None and j_pending.status == "failed" and j_pending.completed_at is not None

    # Stale running job
    db_manager.save_matrix_job(_make_job("stale_running_1", "running"))
    asyncio.run(_boot())
    j_running = db_manager.get_matrix_job("stale_running_1")
    assert j_running is not None and j_running.status == "failed" and j_running.completed_at is not None

    j_done = db_manager.get_matrix_job("done_job_1")
    assert j_done is not None and j_done.status == "completed"


# --- Issue 2.2: Cleanup duplicate active rows before unique index + race-safe creation ---

def test_existing_db_with_duplicate_active_jobs_migrates_cleanly(tmp_path: Path):
    db_path = tmp_path / "legacy_dups.db"
    conn = sqlite3.connect(db_path)
    conn.execute(
        """
        CREATE TABLE matrix_jobs (
            id TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            config_json TEXT NOT NULL,
            results_json TEXT,
            created_at TEXT NOT NULL,
            completed_at TEXT
        )
        """
    )
    conn.execute("INSERT INTO matrix_jobs (id, status, config_json, created_at) VALUES ('dup_1', 'running', '{}', '2026-01-01T00:00:00Z')")
    conn.execute("INSERT INTO matrix_jobs (id, status, config_json, created_at) VALUES ('dup_2', 'running', '{}', '2026-01-01T00:01:00Z')")
    conn.execute("INSERT INTO matrix_jobs (id, status, config_json, created_at) VALUES ('dup_3', 'pending', '{}', '2026-01-01T00:02:00Z')")
    conn.execute("INSERT INTO matrix_jobs (id, status, config_json, created_at) VALUES ('ok_done', 'completed', '{}', '2026-01-01T00:03:00Z')")
    conn.commit()
    conn.close()

    # Must not crash on startup; must fail all stale active rows BEFORE creating unique index
    mgr = DatabaseManager(db_url=f"sqlite:///{db_path.as_posix()}")
    try:
        for jid in ("dup_1", "dup_2", "dup_3"):
            rec = mgr.get_matrix_job(jid)
            assert rec is not None and rec.status == "failed" and rec.completed_at is not None
        assert mgr.get_matrix_job("ok_done").status == "completed"

        # Verify unique index exists and rejects a second concurrent active row
        assert mgr.try_create_matrix_job(_make_job("active_a", "running")) is None
        with mgr.engine.connect() as sa_conn:
            try:
                sa_conn.execute(text(
                    "INSERT INTO matrix_jobs (id, status, config_json, created_at) "
                    "VALUES ('active_b', 'running', '{}', '2026-01-02T00:00:00Z')"
                ))
                sa_conn.commit()
                raised = False
            except Exception:
                sa_conn.rollback()
                raised = True
        assert raised, "Partial unique index must reject a second active matrix job"
    finally:
        mgr.close()


def test_try_create_matrix_job_is_race_safe(tmp_path: Path):
    db_path = tmp_path / "race.db"
    mgr = DatabaseManager(db_url=f"sqlite:///{db_path.as_posix()}")
    try:
        threads_count = 8
        barrier = threading.Barrier(threads_count)
        results = []
        lock = threading.Lock()

        def worker(idx: int):
            barrier.wait()
            conflict_id = mgr.try_create_matrix_job(_make_job(f"race_{idx}", "running"))
            with lock:
                results.append(conflict_id)

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(threads_count)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        winners = [r for r in results if r is None]
        conflicts = [r for r in results if r is not None]
        assert len(winners) == 1, f"Expected exactly 1 winner, got {results}"
        assert len(conflicts) == threads_count - 1
    finally:
        mgr.close()

