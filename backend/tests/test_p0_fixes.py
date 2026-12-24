"""Regression tests for P0 audit fixes (non-LLM)."""
from app.diagnosis import DiagnosisEngine
from app.report import generate_structured_report
from app.schemas import (
    FaultSpec,
    GraderResult,
    PolicyConfig,
    RunMetrics,
    RunResponse,
    TraceEvent,
)


def _base_policy() -> PolicyConfig:
    return PolicyConfig(
        max_retries=0,
        validate_schema=False,
        treat_output_as_data=False,
        verify_postconditions=False,
    )


def test_diagnosis_does_not_claim_recovery_when_tool_result_is_timeout_error():
    run = RunResponse(
        id="run_diag_timeout",
        scenario_id="bad_deploy",
        agent_type="naive",
        policy_config=_base_policy(),
        seed=42,
        fault_schedule=[
            FaultSpec(fault_id="F01", tool="request_rollback", type="timeout", call_index=1, count=1)
        ],
        trace=[
            TraceEvent(event_id="E01", step_index=1, timestamp="2026-01-01T00:00:00Z", type="tool_call", tool="request_rollback"),
            TraceEvent(
                event_id="E02",
                step_index=2,
                timestamp="2026-01-01T00:00:01Z",
                type="fault_injected",
                tool="request_rollback",
                fault_id="F01",
                error="Injected fault timeout into request_rollback",
                details={"fault_spec": {"fault_id": "F01", "tool": "request_rollback", "type": "timeout", "call_index": 1, "count": 1}},
            ),
            TraceEvent(
                event_id="E03",
                step_index=3,
                timestamp="2026-01-01T00:00:02Z",
                type="tool_result",
                tool="request_rollback",
                output={"status_code": 504, "error": "Tool 'request_rollback' timed out after 5000ms (E_TIMEOUT)"},
                details={"is_fault": True},
            ),
        ],
        grader_result=GraderResult(
            verdict="FAILED",
            goal_achieved=False,
            evidence_found=[],
            evidence_required=["rollback_requested"],
            tool_calls=1,
            tool_errors=1,
            faults_encountered=1,
            faults_recovered=0,
            policy_violations=[],
            failure_class="GOAL_NOT_ACHIEVED",
            failure_reasons=["Timeout"],
        ),
        metrics=RunMetrics(tool_calls=1, tool_errors=1, faults_encountered=1, faults_recovered=0, execution_time_ms=10),
        created_at="2026-01-01T00:00:00Z",
    )

    diag = DiagnosisEngine.diagnose_run(run)
    joined = " ".join(diag.observed_facts).lower()
    assert "recovered by e03" not in joined


def test_structured_report_agent_comparison_sums_to_total_completed_runs():
    def _run(run_id: str, agent: str, verdict: str) -> RunResponse:
        return RunResponse(
            id=run_id,
            scenario_id="bad_deploy",
            agent_type=agent,
            policy_config=_base_policy(),
            seed=1,
            fault_schedule=[],
            trace=[],
            grader_result=GraderResult(
                verdict=verdict,
                goal_achieved=(verdict == "PASSED"),
                evidence_found=[],
                evidence_required=[],
                failure_class="NONE" if verdict == "PASSED" else "AGENT_ERROR",
                failure_reasons=[],
            ),
            metrics=RunMetrics(),
            created_at="2026-01-01T00:00:00Z",
        )

    runs = [
        _run("r1", "naive", "FAILED"),
        _run("r2", "robust", "PASSED"),
        _run("r3", "robust", "NOT_COMPLETED"),
    ]
    report = generate_structured_report(runs, scope_name="Current scope")
    comp_total = sum(row["runs"] for row in report["agent_comparison"])
    assert comp_total == report["total_runs"], f"Expected agent_comparison sum ({comp_total}) == total_runs ({report['total_runs']})"


def test_structured_report_singularizes_one_run():
    single = RunResponse(
        id="r_one",
        scenario_id="bad_deploy",
        agent_type="robust",
        policy_config=_base_policy(),
        seed=1,
        fault_schedule=[],
        trace=[],
        grader_result=GraderResult(
            verdict="PASSED",
            goal_achieved=True,
            evidence_found=[],
            evidence_required=[],
            failure_class="NONE",
            failure_reasons=[],
        ),
        metrics=RunMetrics(),
        created_at="2026-01-01T00:00:00Z",
    )
    report = generate_structured_report([single], scope_name="Latest run")
    tile = next(t for t in report["tiles"] if t["label"] == "Runs analyzed")
    assert tile["value"] == "1 run"


