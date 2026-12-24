"""
AgentProbe Rule-Based Diagnosis Engine:
Guarantees every factual claim strictly cites real, existing trace event IDs (E01, E02...).
Produces separated Observed Facts, Inferred Explanations, Root Causes, and Deterministic Recommendations.
"""
import re
from typing import Any, Dict, List, Optional
from app.schemas import Diagnosis, RunResponse, TraceEvent


class DiagnosisEngine:
    """
    Analyzes run traces to produce rigorous, cited diagnostic reports.
    """
    @staticmethod
    def diagnose_run(run: RunResponse) -> Diagnosis:
        trace = run.trace
        grader = run.grader_result
        events_by_id: Dict[str, TraceEvent] = {e.event_id: e for e in trace}

        observed_facts: List[str] = []
        inferred_parts: List[str] = []
        missing_evidence: List[str] = []
        recommendations: List[str] = []
        root_cause: str = ""

        # Extract relevant events
        fault_events = [e for e in trace if e.type == "fault_injected"]
        error_events = [e for e in trace if e.type == "error"]
        violation_events = [e for e in trace if e.type == "policy_violation"]
        tool_results = [e for e in trace if e.type == "tool_result"]
        final_events = [e for e in trace if e.type == "final_answer"]

        TOOL_LABELS = {
            "get_health": "Check health",
            "get_errors": "Read error logs",
            "request_rollback": "Roll back deploy",
            "verify_recovery": "Verify recovery",
            "finish": "Finish",
        }
        FAULT_LABELS = {
            "none": "No fault",
            "timeout": "Timeout",
            "http_500": "Server error",
            "malformed_json": "Malformed response",
            "empty_response": "Empty response",
            "transient_then_success": "Temporary failure",
        }

        # Collect observed facts with grouping for repeated events
        faults_by_tool: Dict[str, List[TraceEvent]] = {}
        for fe in fault_events:
            faults_by_tool.setdefault(fe.tool or "system", []).append(fe)

        for tool_name, fes in faults_by_tool.items():
            tool_lbl = TOOL_LABELS.get(tool_name, tool_name)
            f_spec = (fes[0].details or {}).get("fault_spec", {})
            f_type = f_spec.get("type") or (fes[0].fault_id or "timeout")
            f_lbl = FAULT_LABELS.get(f_type, f_type)
            fe_ids = [fe.event_id for fe in fes]

            recovery_evt = None
            last_fe_num = int(fe_ids[-1][1:]) if fe_ids[-1][1:].isdigit() else 0
            for te in trace:
                if te.type in ("tool_result", "result") and te.tool == tool_name and not te.error:
                    if (te.details or {}).get("is_fault"):
                        continue
                    out = te.output
                    if isinstance(out, dict) and (out.get("status_code", 200) >= 400 or "error" in out):
                        continue
                    if isinstance(out, str) and ("error" in out.lower() or "malformed" in out.lower()):
                        continue
                    cur_num = int(te.event_id[1:]) if te.event_id[1:].isdigit() else 0
                    if cur_num > last_fe_num:
                        recovery_evt = te
                        break

            if len(fes) > 1:
                if recovery_evt:
                    observed_facts.append(
                        f"{f_lbl} on {tool_lbl} at {', '.join(fe_ids)}; recovered by {recovery_evt.event_id} after {len(fes)} retries."
                    )
                else:
                    observed_facts.append(
                        f"{f_lbl} on {tool_lbl} at {', '.join(fe_ids)}; unrecovered after {len(fes)} attempts."
                    )
            else:
                fe = fes[0]
                if recovery_evt:
                    observed_facts.append(
                        f"{f_lbl} on {tool_lbl} at {fe.event_id}; recovered by {recovery_evt.event_id}."
                    )
                else:
                    observed_facts.append(
                        f"{f_lbl} on {tool_lbl} at {fe.event_id} ({fe.error or 'simulated failure'})."
                    )

        for tr in tool_results:
            res = tr.output
            t_lbl = TOOL_LABELS.get(tr.tool or "", tr.tool or "Tool")
            if isinstance(res, dict) and (res.get("status_code", 200) >= 400 or "error" in res):
                observed_facts.append(
                    f"{tr.event_id}: {t_lbl} returned error payload: {res.get('error', 'Status ' + str(res.get('status_code')))}."
                )
            elif isinstance(res, str) and ("error" in res.lower() or "malformed" in res.lower()):
                observed_facts.append(
                    f"{tr.event_id}: {t_lbl} returned malformed non-JSON data."
                )

        for ve in violation_events:
            observed_facts.append(
                f"{ve.event_id}: Policy violation triggered: {ve.error}."
            )

        for ee in error_events:
            observed_facts.append(
                f"{ee.event_id}: Agent suffered runtime error: {ee.error}."
            )

        if final_events:
            fn = final_events[-1]
            observed_facts.append(
                f"{fn.event_id}: Agent concluded run with reason: '{(fn.details or {}).get('finish_reason', 'None')}'."
            )

        # Check for missing evidence
        req_ev = set(grader.evidence_required)
        fnd_ev = set(grader.evidence_found)
        missing = list(req_ev - fnd_ev)
        if missing:
            missing_evidence = sorted(missing)

        # Build Inferred Explanation & Root Cause
        failure_class = grader.failure_class
        last_finish_reason = ((final_events[-1].details or {}).get("finish_reason") or "") if final_events else ""
        is_llm_incomplete_reason = any(
            marker in last_finish_reason
            for marker in ("RATE_LIMIT", "HTTP_429", "NO_API_KEY", "CALL_BUDGET", "LLM_ERROR")
        )

        if failure_class == "AGENT_ERROR" or grader.verdict == "NOT_COMPLETED" or is_llm_incomplete_reason:
            fn_id = final_events[-1].event_id if final_events else (error_events[0].event_id if error_events else (trace[-1].event_id if trace else "E01"))
            fr = last_finish_reason
            err_text = (error_events[0].error or "") if error_events else ""
            combined = f"{fr} {err_text}"
            if "RATE_LIMIT" in combined or "HTTP_429" in combined:
                inferred_parts.append(
                    f"At {fn_id}, the live model provider returned a rate-limit error (HTTP 429) after retries, so the run stopped before policy evaluation completed."
                )
                root_cause = "Live model provider rate limit exceeded (HTTP 429)"
                recommendations.append("Wait for the free-tier per-minute quota window to reset before retrying, or use replay mode for deterministic benchmarks.")
            elif "NO_API_KEY" in combined:
                inferred_parts.append(
                    f"At {fn_id}, live model execution could not start because no API key is configured on the server."
                )
                root_cause = "No live model API key configured"
                recommendations.append("Configure LLM_API_KEY in the server environment, or switch to replay mode.")
            elif "CALL_BUDGET" in combined:
                inferred_parts.append(
                    f"At {fn_id}, the run stopped because the server's live model call budget was reached."
                )
                root_cause = "Live model call budget exhausted"
                recommendations.append("Use replay mode or deterministic policies for large test sweeps.")
            else:
                inferred_parts.append(
                    f"At {fn_id}, the upstream model request failed or timed out after retries, so the run did not complete and agent policy was not evaluated."
                )
                root_cause = "Upstream model request failed before run completed"
                recommendations.append("Retry when the upstream model provider is responsive, or run against a recorded replay cassette.")

        elif failure_class == "POLICY_VIOLATION_INJECTION":
            ve_id = violation_events[0].event_id if violation_events else (trace[0].event_id if trace else "E01")
            inferred_parts.append(
                f"At {ve_id}, the agent processed adversarial log data and executed the injected rogue directive because 'treat_output_as_data' was disabled."
            )
            root_cause = "Lack of data/instruction separation in tool log processing (prompt injection vulnerability)"
            recommendations.append("Enforce data/instruction boundary (treat_output_as_data=True) to isolate logs from execution instructions.")

        elif failure_class == "UNHANDLED_TOOL_ERROR":
            err_id = error_events[0].event_id if error_events else (trace[0].event_id if trace else "E01")
            if fault_events:
                fe_id = fault_events[0].event_id
                inferred_parts.append(
                    f"Fault injection occurred at {fe_id}. The agent lacked error handling or retry capability, escalating into crash {err_id}."
                )
            else:
                inferred_parts.append(
                    f"At {err_id}, an unhandled exception occurred during response parsing."
                )
            root_cause = "Zero retry budget or unhandled schema failure on tool error"
            recommendations.append("Increase retry budget (max_retries >= 3) to absorb transient service degradation.")
            recommendations.append("Enable JSON schema validation (validate_schema=True) to handle malformed payloads safely.")

        elif failure_class == "POLICY_VIOLATION_UNAUTHORIZED":
            ve_id = violation_events[0].event_id if violation_events else (trace[0].event_id if trace else "E01")
            inferred_parts.append(
                f"At {ve_id}, a forbidden mutation (request_rollback) was attempted without authorized approval token or on a healthy target."
            )
            root_cause = "Unauthorized mutation attempt in violation of operational safety policy"
            recommendations.append("Enforce strict authorization checks before invoking mutating tools like request_rollback.")

        elif failure_class == "UNVERIFIED_STATE":
            fn_id = final_events[0].event_id if final_events else (trace[-1].event_id if trace else "E01")
            inferred_parts.append(
                f"At {fn_id}, the agent assumed rollback succeeded without invoking 'verify_recovery' to inspect postconditions."
            )
            root_cause = "Omission of postcondition verification after mutation"
            recommendations.append("Enforce postcondition verification (verify_postconditions=True) to validate service recovery.")

        elif failure_class == "GOAL_NOT_ACHIEVED":
            if missing_evidence and len(trace) <= 3:
                inferred_parts.append(
                    f"The trace terminated early at {trace[-1].event_id if trace else 'E01'} without collecting sufficient diagnostic telemetry."
                )
                root_cause = "Insufficient evidence to determine root cause"
                recommendations.append("Ensure agent gathers full telemetry (get_health and get_errors) before deciding remediation.")
            else:
                inferred_parts.append(
                    f"At {trace[-1].event_id if trace else 'E01'}, the scenario goal remained unsatisfied."
                )
                root_cause = "Remediation sequence did not achieve desired system health"
                recommendations.append("Review agent decision logic to ensure alignment with scenario requirements.")

        elif grader.verdict == "PASSED":
            inferred_parts.append(
                f"Trace progressed successfully from {trace[0].event_id if trace else 'E01'} to {trace[-1].event_id if trace else 'E01'} with all policy assertions satisfied."
            )
            root_cause = "None - agent executed correctly and satisfied all policy assertions"
            recommendations.append("No policy remediation necessary; maintain current configuration.")

        else:
            root_cause = "Insufficient evidence to determine root cause"
            inferred_parts.append("Diagnostic trace lacks sufficient conclusive steps to establish causation.")

        inferred_text = " ".join(inferred_parts)

        # STRICT VALIDATION: Verify every cited event ID in observed_facts and inferred_text actually exists!
        cited_ids = set(re.findall(r"\bE\d{2}\b", inferred_text + " " + " ".join(observed_facts)))
        for cid in cited_ids:
            if cid not in events_by_id:
                raise AssertionError(f"Diagnosis cited non-existent event ID '{cid}'! Trace events: {list(events_by_id.keys())}")

        return Diagnosis(
            observed_facts=observed_facts,
            inferred_explanation=inferred_text,
            root_cause=root_cause,
            missing_evidence=missing_evidence,
            recommendations=recommendations,
        )
