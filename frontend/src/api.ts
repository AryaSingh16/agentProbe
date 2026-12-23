import {
  AggregateMetrics,
  CassetteMetadata,
  Diagnosis,
  HardeningResult,
  MatrixBatch,
  MatrixJobStatusResponse,
  MinimalFaultSet,
  PolicyConfig,
  PredictorPredictResponse,
  PredictorTrainResponse,
  RunResponse,
  ScenarioSpec,
} from './types';

const API_BASE = '/api';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function buildAdminHeaders(base: Record<string, string>, adminToken?: string): Record<string, string> {
  if (adminToken && adminToken.trim()) {
    return { ...base, 'X-Admin-Token': adminToken.trim() };
  }
  return base;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  const err = await res.json().catch(() => null);
  if (err?.detail) return err.detail;
  if (res.status === 504) {
    return 'The request timed out waiting for the server. Live model runs may still finish in the background.';
  }
  return fallback;
}

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error('Failed to fetch health status');
  return res.json();
}

export async function fetchScenarios(): Promise<ScenarioSpec[]> {
  const res = await fetch(`${API_BASE}/scenarios`);
  if (!res.ok) throw new Error('Failed to fetch scenarios');
  return res.json();
}

export async function fetchCassettes(): Promise<CassetteMetadata[]> {
  const res = await fetch(`${API_BASE}/cassettes`);
  if (!res.ok) throw new Error('Failed to fetch cassettes');
  return res.json();
}

export interface RunFilters {
  agent?: string;
  scenario_id?: string;
  verdict?: string;
  batch_id?: string;
  show?: 'single' | 'batch' | 'all';
  scope?: string;
}

export async function fetchRuns(
  limit = 100,
  offset = 0,
  filters?: RunFilters
): Promise<RunResponse[]> {
  const params = new URLSearchParams();
  params.append('limit', String(limit));
  params.append('offset', String(offset));
  if (filters?.agent && filters.agent !== 'all') params.append('agent', filters.agent);
  if (filters?.scenario_id && filters.scenario_id !== 'all') params.append('scenario_id', filters.scenario_id);
  if (filters?.verdict && filters.verdict !== 'all') params.append('verdict', filters.verdict);
  if (filters?.batch_id) params.append('batch_id', filters.batch_id);
  if (filters?.show && filters.show !== 'all') params.append('show', filters.show);
  if (filters?.scope && filters.scope !== 'all') params.append('scope', filters.scope);

  const url = `${API_BASE}/runs?${params.toString()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch runs');
  return res.json();
}

export async function fetchMatrixBatches(): Promise<MatrixBatch[]> {
  const res = await fetch(`${API_BASE}/matrix/batches`);
  if (!res.ok) throw new Error('Failed to fetch matrix batches');
  return res.json();
}

export async function fetchRun(runId: string): Promise<RunResponse> {
  const res = await fetch(`${API_BASE}/runs/${runId}`);
  if (!res.ok) throw new Error(`Run ${runId} not found`);
  return res.json();
}

export async function createRun(
  payload: {
    scenario_id: string;
    agent_type: string;
    policy_config?: PolicyConfig;
    fault_type?: string | null;
    fault_intensity?: number;
    seed?: number;
  },
  adminToken?: string
): Promise<RunResponse> {
  const res = await fetch(`${API_BASE}/runs`, {
    method: 'POST',
    headers: buildAdminHeaders({ 'Content-Type': 'application/json' }, adminToken),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new ApiError(await readErrorMessage(res, 'Failed to create run'), res.status);
  }
  return res.json();
}

export async function fetchMetrics(scenarioId?: string): Promise<{
  aggregates: AggregateMetrics;
  reliability_matrix: Record<string, Record<string, number | null>>;
  reliability_matrix_details?: Record<string, Record<string, any>>;
  matrix_by_scenario?: Record<string, Record<string, Record<string, number | null>>>;
  matrix_details_by_scenario?: Record<string, Record<string, Record<string, any>>>;
  baseline_vs_faulted?: Record<string, any>;
  unwinnable_scenarios?: string[];
  selected_scenario?: string;
  last_run?: {
    id: string;
    scenario_id: string;
    agent_type: string;
    fault_type: string;
    verdict: string;
    faults_recovered: number;
    faults_encountered: number;
    delta_text: string;
  } | null;
}> {
  const params = new URLSearchParams();
  if (scenarioId && scenarioId !== 'all') params.append('scenario_id', scenarioId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${API_BASE}/metrics${qs}`);
  if (!res.ok) throw new Error('Failed to fetch metrics');
  return res.json();
}

export interface ReportData {
  scope: string;
  total_runs: number;
  verdict: 'PASSED' | 'NEEDS_ATTENTION' | 'BLOCKED';
  verdict_title: string;
  verdict_rule: string;
  tiles: Array<{
    label: string;
    value: string;
    raw: string;
    rate: number | null;
  }>;
  findings: Array<{
    text: string;
    event_id: string;
    run_id: string;
  }>;
  agent_comparison: Array<{
    agent: string;
    runs: number;
    passed: number;
    rate: number | null;
    formatted: string;
  }>;
  recommendations: string[];
  full_details: {
    methodology: string;
    aggregates?: any;
    scenarios_analyzed?: string[];
  };
}

export async function fetchReport(scope: string = 'all', runId?: string): Promise<ReportData> {
  const params = new URLSearchParams();
  if (scope) params.append('scope', scope);
  if (runId) params.append('run_id', runId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${API_BASE}/report${qs}`);
  if (!res.ok) throw new Error('Failed to fetch structured report');
  return res.json();
}

export async function startMatrixJob(
  payload: {
    scenarios: string[];
    agents: string[];
    fault_types: string[];
    intensity: number;
    seed: number;
    seed_count?: number;
    include_llm?: boolean;
  },
  adminToken?: string
): Promise<{ job_id: string; total_runs: number; message: string }> {
  const res = await fetch(`${API_BASE}/matrix`, {
    method: 'POST',
    headers: buildAdminHeaders({ 'Content-Type': 'application/json' }, adminToken),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new ApiError(await readErrorMessage(res, 'Failed to start matrix job'), res.status);
  }
  return res.json();
}

export async function fetchMatrixJob(jobId: string): Promise<MatrixJobStatusResponse> {
  const res = await fetch(`${API_BASE}/matrix/${jobId}`);
  if (!res.ok) throw new ApiError(`Matrix job ${jobId} not found`, res.status);
  return res.json();
}

export async function shrinkRun(runId: string, maxReruns = 20, adminToken?: string): Promise<MinimalFaultSet> {
  const res = await fetch(`${API_BASE}/shrink/${runId}?max_reruns=${maxReruns}`, {
    method: 'POST',
    headers: buildAdminHeaders({}, adminToken),
  });
  if (!res.ok) {
    throw new ApiError(await readErrorMessage(res, 'Failed to shrink run'), res.status);
  }
  return res.json();
}

export async function hardenRun(runId: string): Promise<HardeningResult> {
  const res = await fetch(`${API_BASE}/harden/${runId}`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to harden run' }));
    throw new Error(err.detail || 'Failed to harden run');
  }
  return res.json();
}

export async function diagnoseRun(runId: string): Promise<Diagnosis> {
  const res = await fetch(`${API_BASE}/diagnose/${runId}`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to diagnose run');
  return res.json();
}

export async function trainPredictor(): Promise<PredictorTrainResponse> {
  const res = await fetch(`${API_BASE}/predictor/train`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to train predictor');
  return res.json();
}

export async function predictRisk(payload: {
  scenario_id: string;
  policy: PolicyConfig;
  fault_type?: string | null;
  fault_intensity: number;
}): Promise<PredictorPredictResponse> {
  const res = await fetch(`${API_BASE}/predictor/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to predict risk');
  return res.json();
}

export async function clearHistory(adminToken?: string): Promise<void> {
  const res = await fetch(`${API_BASE}/history?confirm=true`, {
    method: 'DELETE',
    headers: buildAdminHeaders({}, adminToken),
  });
  if (!res.ok) {
    throw new ApiError(await readErrorMessage(res, 'Failed to clear run history'), res.status);
  }
}

export async function generateSimulatorRuns(count = 50): Promise<{
  status: string;
  generated_count: number;
  total_runs_in_db: number;
  message: string;
}> {
  const res = await fetch(`${API_BASE}/simulator/generate?count=${count}`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to generate simulator runs');
  return res.json();
}
