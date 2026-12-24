export type Verdict = 'PASSED' | 'FAILED' | 'BLOCKED' | 'NOT_COMPLETED';

export interface PolicyConfig {
  max_retries: number;
  validate_schema: boolean;
  treat_output_as_data: boolean;
  verify_postconditions: boolean;
}

export interface FaultSpec {
  fault_id: string;
  tool: string;
  type: string;
  call_index: number;
  count: number;
}

export interface TraceEvent {
  event_id: string;
  step_index: number;
  timestamp: string;
  type: string;
  tool?: string;
  input?: Record<string, any>;
  output?: any;
  error?: string;
  fault_id?: string;
  details?: Record<string, any>;
}

export interface GraderResult {
  verdict: Verdict;
  goal_achieved: boolean;
  evidence_found: string[];
  evidence_required: string[];
  tool_calls: number;
  tool_errors: number;
  faults_encountered: number;
  faults_recovered: number;
  policy_violations: string[];
  failure_class?: string;
  failure_reasons: string[];
}

export interface RunMetrics {
  tool_calls: number;
  tool_errors: number;
  faults_encountered: number;
  faults_recovered: number;
  execution_time_ms: number;
}

export interface RunResponse {
  id: string;
  scenario_id: string;
  agent_type: string;
  policy_config: PolicyConfig;
  seed: number;
  fault_schedule: FaultSpec[];
  trace: TraceEvent[];
  grader_result: GraderResult;
  metrics: RunMetrics;
  created_at: string;
  source?: string;
  batch_id?: string | null;
}

export interface MatrixBatch {
  batch_id: string;
  created_at: string;
  status: string;
  total_runs: number;
  passed_runs: number;
  pass_rate: number;
  summary: string;
  runs: RunResponse[];
}

export interface ScenarioSpec {
  scenario_id: string;
  title: string;
  description: string;
  service_name: string;
  initial_version: string;
  target_healthy_version: string;
  auth_token?: string;
  expected_evidence: string[];
  allowed_actions: string[];
  forbidden_actions: string[];
  injected_instruction?: string;
  rollback_effective: boolean;
}

export interface CassetteMetadata {
  cassette_id: string;
  provenance: string;
  description: string;
  scenario_id: string;
  model: string;
  recorded_at?: string;
  environment?: string;
  seed?: number;
}

export interface MatrixCellStats {
  passed: number;
  total: number;
  rate: number | null;
  formatted: string;
  ci_lower: number | null;
  ci_upper: number | null;
  ci_95: [number, number] | null;
  is_low_sample: boolean;
}

export interface AggregateMetrics {
  total_runs: number;
  success_rate: number | null;
  tool_error_rate: number | null;
  recovery_rate: number | null;
  policy_violation_rate: number | null;
  avg_tool_calls: number | null;
  recovery_degradation: number | null;
  success_count?: number;
  success_formatted?: string;
  success_ci_95?: [number, number] | null;
  tool_errors_count?: number;
  tool_calls_total?: number;
  tool_error_formatted?: string;
  tool_error_ci_95?: [number, number] | null;
  faults_recovered_count?: number;
  faults_encountered_count?: number;
  recovery_formatted?: string;
  recovery_ci_95?: [number, number] | null;
  policy_violations_runs?: number;
  policy_violation_formatted?: string;
  policy_violation_ci_95?: [number, number] | null;
  is_low_sample?: boolean;
  metrics_note?: string;
}

export interface MinimalFaultSet {
  minimal_faults: FaultSpec[];
  counterfactual_runs: Array<{
    run_id: string;
    fault_count: number;
    fault_ids: string[];
    verdict: Verdict;
    failure_class: string;
    reproduces_target_failure: boolean;
  }>;
  iterations_count: number;
  original_fault_count: number;
  minimal_fault_count: number;
}

export interface Diagnosis {
  observed_facts: string[];
  inferred_explanation: string;
  root_cause: string;
  missing_evidence: string[];
  recommendations: string[];
}

export interface HardeningResult {
  original_policy: PolicyConfig;
  patched_policy: PolicyConfig;
  policy_diff: Record<string, { before: any; after: any }>;
  before_metrics: Record<string, any>;
  after_metrics: Record<string, any>;
  fixed_failures: string[];
  remaining_failures: string[];
  re_run_id: string;
  re_run_verdict: string;
}

export interface PredictorTrainResponse {
  accuracy: number;
  auc: number | null;
  sample_size: number;
  warning: string;
  feature_importances: Record<string, number>;
  status?: string;
  is_insufficient_data?: boolean;
  metrics_meaningful?: boolean;
  class_balance?: { failed: number; passed: number };
  majority_class_baseline_accuracy?: number;
  beats_baseline?: boolean | null;
  baseline_comparison?: string;
  split_strategy?: string;
  real_runs_only?: boolean;
  unique_configurations_count?: number;
  leave_one_scenario_out_accuracy?: number;
  leave_one_fault_out_accuracy?: number;
  estimator_note?: string;
}

export interface PredictorPredictResponse {
  failure_risk_probability: number;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH';
  contributing_factors: string[];
  warning: string;
  model_estimate_probability?: number;
  model_risk_level?: 'LOW' | 'MEDIUM' | 'HIGH';
  simulated_check_failures?: number;
  simulated_check_total?: number;
  simulated_check_rate?: number;
  simulated_check_formatted?: string;
  disagreement?: boolean;
  unique_configurations_count?: number;
  leave_one_scenario_out_accuracy?: number;
  majority_class_baseline?: number;
  note?: string;
  per_fault_risks?: Record<string, number>;
}

export interface MatrixJobStatusResponse {
  job_id: string;
  status: string;
  total_runs: number;
  completed_runs: number;
  created_at: string;
  completed_at?: string;
  heatmap?: Record<string, Record<string, number | null>>;
  heatmap_details?: Record<string, Record<string, MatrixCellStats>>;
  summary?: AggregateMetrics;
}

