"""
Security hardening tests for AgentProbe.
Covers ADMIN_TOKEN enforcement (including all live-LLM code paths),
rate limiting, input caps, error sanitization, and production /docs disabling.
"""
import pytest
from fastapi.testclient import TestClient

from app.db import db_manager
from app.main import app
from app.runner import run_experiment
from app.schemas import RunCreateRequest

client = TestClient(app)


# --- Issue 1.1: ADMIN_TOKEN enforcement ---

def test_admin_token_required_for_delete_history(monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "s3cr3t-test-token")
    monkeypatch.setenv("ENVIRONMENT", "development")

    # Missing header -> 401
    res_missing = client.delete("/api/history?confirm=true")
    assert res_missing.status_code == 401

    # Wrong header -> 401
    res_wrong = client.delete("/api/history?confirm=true", headers={"X-Admin-Token": "wrong"})
    assert res_wrong.status_code == 401

    # Correct header -> 200
    res_ok = client.delete("/api/history?confirm=true", headers={"X-Admin-Token": "s3cr3t-test-token"})
    assert res_ok.status_code == 200


def test_admin_token_required_for_matrix(monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "s3cr3t-test-token")
    monkeypatch.setenv("ENVIRONMENT", "development")

    payload = {
        "scenarios": ["bad_deploy"],
        "agents": ["robust"],
        "fault_types": ["none"],
        "intensity": 0,
        "seed": 42,
        "seed_count": 1,
    }
    assert client.post("/api/matrix", json=payload).status_code == 401
    assert client.post("/api/matrix", json=payload, headers={"X-Admin-Token": "bad"}).status_code == 401
    res_ok = client.post("/api/matrix", json=payload, headers={"X-Admin-Token": "s3cr3t-test-token"})
    assert res_ok.status_code == 200


def test_admin_token_required_for_live_llm_run_and_public_runs_stay_open(monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "s3cr3t-test-token")
    monkeypatch.setenv("ENVIRONMENT", "development")

    # Live LLM run rejected without/wrong token
    live_payload = {"scenario_id": "bad_deploy", "agent_type": "llm-live", "seed": 11}
    assert client.post("/api/runs", json=live_payload).status_code == 401
    assert client.post("/api/runs", json=live_payload, headers={"X-Admin-Token": "bad"}).status_code == 401

    # Live LLM run accepted with valid token (no API key -> graceful NOT_COMPLETED, not 401)
    res_live = client.post("/api/runs", json=live_payload, headers={"X-Admin-Token": "s3cr3t-test-token"})
    assert res_live.status_code == 200

    # Deterministic and replay runs stay public without header
    res_det = client.post("/api/runs", json={"scenario_id": "bad_deploy", "agent_type": "robust", "seed": 12})
    assert res_det.status_code == 200
    res_replay = client.post("/api/runs", json={"scenario_id": "bad_deploy", "agent_type": "llm-replay", "seed": 13})
    assert res_replay.status_code == 200


def test_admin_token_required_for_shrink_on_live_llm_run(monkeypatch):
    """Shrinking a stored llm-live run re-runs run_experiment with agent_type='llm-live'."""
    monkeypatch.setenv("ADMIN_TOKEN", "s3cr3t-test-token")
    monkeypatch.setenv("ENVIRONMENT", "development")

    # Store an llm-live run directly
    live_run = run_experiment(RunCreateRequest(
        scenario_id="bad_deploy",
        agent_type="llm-live",
        fault_type="timeout",
        fault_intensity=1,
        seed=501,
    ))
    db_manager.save_run(live_run, source="user")

    assert client.post(f"/api/shrink/{live_run.id}").status_code == 401
    assert client.post(f"/api/shrink/{live_run.id}", headers={"X-Admin-Token": "wrong"}).status_code == 401
    res_ok = client.post(f"/api/shrink/{live_run.id}", headers={"X-Admin-Token": "s3cr3t-test-token"})
    assert res_ok.status_code == 200


def test_production_refuses_admin_endpoints_when_token_unset(monkeypatch):
    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    monkeypatch.setenv("ENVIRONMENT", "production")

    assert client.delete("/api/history?confirm=true").status_code == 503
    assert client.post("/api/matrix", json={
        "scenarios": ["bad_deploy"],
        "agents": ["robust"],
        "fault_types": ["none"],
        "intensity": 0,
        "seed": 42,
        "seed_count": 1,
    }).status_code == 503
    assert client.post("/api/runs", json={
        "scenario_id": "bad_deploy",
        "agent_type": "llm-live",
        "seed": 77,
    }).status_code == 503

    # Store an llm-live run and verify shrink also fails closed with 503
    live_run = run_experiment(RunCreateRequest(
        scenario_id="bad_deploy",
        agent_type="llm-live",
        fault_type="timeout",
        fault_intensity=1,
        seed=502,
    ))
    db_manager.save_run(live_run, source="user")
    assert client.post(f"/api/shrink/{live_run.id}").status_code == 503

    # Deterministic and replay runs remain public even in production with unset token
    assert client.post("/api/runs", json={"scenario_id": "bad_deploy", "agent_type": "robust", "seed": 78}).status_code == 200
    assert client.post("/api/runs", json={"scenario_id": "bad_deploy", "agent_type": "llm-replay", "seed": 79}).status_code == 200


# --- Issue 1.3: Rate limiting & input caps ---

def test_rate_limit_blocks_excessive_post_and_delete(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_POST_PER_MIN", "2")
    monkeypatch.setenv("RATE_LIMIT_SENSITIVE_PER_MIN", "2")
    monkeypatch.setenv("ENVIRONMENT", "development")

    # POST /api/predictor/predict (normal POST limit = 2)
    payload = {
        "scenario_id": "bad_deploy",
        "policy": {"max_retries": 0, "validate_schema": False, "treat_output_as_data": False, "verify_postconditions": False},
        "fault_type": "timeout",
        "fault_intensity": 1,
    }
    assert client.post("/api/predictor/predict", json=payload).status_code == 200
    assert client.post("/api/predictor/predict", json=payload).status_code == 200
    res_429 = client.post("/api/predictor/predict", json=payload)
    assert res_429.status_code == 429
    assert "retry-after" in {k.lower() for k in res_429.headers.keys()}

    # DELETE /api/history (sensitive limit = 2)
    assert client.delete("/api/history?confirm=true").status_code == 200
    assert client.delete("/api/history?confirm=true").status_code == 200
    assert client.delete("/api/history?confirm=true").status_code == 429


def test_input_caps_reject_oversized_lists_seeds_and_strings():
    # Oversized scenario_id string
    assert client.post("/api/runs", json={
        "scenario_id": "a" * 200,
        "agent_type": "robust",
        "seed": 1,
    }).status_code == 422

    # Out-of-bounds seed
    assert client.post("/api/runs", json={
        "scenario_id": "bad_deploy",
        "agent_type": "robust",
        "seed": 9_999_999_999,
    }).status_code == 422
    assert client.post("/api/runs", json={
        "scenario_id": "bad_deploy",
        "agent_type": "robust",
        "seed": -5,
    }).status_code == 422

    # Oversized custom_fault_schedule
    big_faults = [
        {"fault_id": f"F{i}", "tool": "get_health", "type": "timeout", "call_index": 1, "count": 1}
        for i in range(60)
    ]
    assert client.post("/api/runs", json={
        "scenario_id": "bad_deploy",
        "agent_type": "robust",
        "custom_fault_schedule": big_faults,
    }).status_code == 422

    # Oversized matrix lists and seed_count
    assert client.post("/api/matrix", json={
        "scenarios": ["bad_deploy"] * 25,
        "agents": ["robust"],
        "fault_types": ["none"],
        "seed_count": 1,
    }).status_code == 422
    assert client.post("/api/matrix", json={
        "scenarios": ["bad_deploy"],
        "agents": ["robust"],
        "fault_types": ["none"],
        "seeds": list(range(30)),
    }).status_code == 422
    assert client.post("/api/matrix", json={
        "scenarios": ["bad_deploy"],
        "agents": ["robust"],
        "fault_types": ["none"],
        "seed_count": 50,
    }).status_code == 422


# --- Issue 1.4: Never return str(e) to clients ---

def test_errors_never_leak_exception_text(monkeypatch):
    import app.api as api_module

    def boom_value(_req):
        raise ValueError("SECRET_INTERNAL_VALUE_PATH_XYZ")

    def boom_runtime(_req):
        raise RuntimeError("SECRET_DB_CREDENTIAL_XYZ")

    monkeypatch.setattr(api_module, "run_experiment", boom_value)
    r1 = client.post("/api/runs", json={"scenario_id": "bad_deploy", "agent_type": "robust", "seed": 900})
    assert r1.status_code == 400
    assert "SECRET_INTERNAL_VALUE_PATH_XYZ" not in r1.text

    monkeypatch.setattr(api_module, "run_experiment", boom_runtime)
    r2 = client.post("/api/runs", json={"scenario_id": "bad_deploy", "agent_type": "robust", "seed": 901})
    assert r2.status_code == 500
    assert "SECRET_DB_CREDENTIAL_XYZ" not in r2.text

    # Global unhandled exception handler
    no_raise_client = TestClient(app, raise_server_exceptions=False)
    monkeypatch.setattr(api_module.db_manager, "list_runs", lambda **_kw: (_ for _ in ()).throw(RuntimeError("SECRET_UNHANDLED_XYZ")))
    r3 = no_raise_client.get("/api/runs")
    assert r3.status_code == 500
    assert "SECRET_UNHANDLED_XYZ" not in r3.text


# --- Issue 1.7: Disable /docs in production ---

def test_production_disables_docs_and_openapi(monkeypatch):
    import importlib
    import app.main as main_module

    monkeypatch.setenv("ENVIRONMENT", "production")
    importlib.reload(main_module)
    try:
        prod_client = TestClient(main_module.app)
        assert prod_client.get("/docs").status_code == 404
        assert prod_client.get("/redoc").status_code == 404
        assert prod_client.get("/openapi.json").status_code == 404
        root_res = prod_client.get("/", follow_redirects=False)
        assert root_res.status_code == 200
        assert root_res.json()["status"] == "ok"
    finally:
        monkeypatch.setenv("ENVIRONMENT", "development")
        importlib.reload(main_module)



