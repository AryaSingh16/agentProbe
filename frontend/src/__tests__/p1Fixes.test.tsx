import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { AppContent } from '../App';
import { Overview } from '../pages/Overview';
import { RunLab } from '../pages/RunLab';
import { TraceDiagnosis } from '../pages/TraceDiagnosis';
import { InsightsExport } from '../pages/InsightsExport';

function makeQC() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

const passedRun = {
  id: 'run_pass_1',
  scenario_id: 'bad_deploy',
  agent_type: 'robust',
  seed: 42,
  policy_config: { max_retries: 3, validate_schema: true, treat_output_as_data: true, verify_postconditions: true },
  fault_schedule: [],
  trace: [],
  grader_result: {
    verdict: 'PASSED',
    goal_achieved: true,
    evidence_found: [],
    evidence_required: [],
    tool_calls: 2,
    tool_errors: 0,
    faults_encountered: 0,
    faults_recovered: 0,
    policy_violations: [],
    failure_class: 'NONE',
    failure_reasons: [],
  },
  metrics: { tool_calls: 2, tool_errors: 0, faults_encountered: 0, faults_recovered: 0, execution_time_ms: 10 },
  created_at: '2026-12-23T10:00:00Z',
  source: 'user',
  batch_id: null,
};

describe('P1 Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('AppContent renders a 404 fallback on unknown routes instead of blank main', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok', llm_mode: 'replay' }) });
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={['/does-not-exist']}>
          <AppContent />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText(/Page not found/i)).toBeInTheDocument();
  });

  it('RunLab disables Run Faulted Experiment when fault is none and exposes matrix seed count selector', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/scenarios')) {
        return Promise.resolve({
          ok: true,
          json: async () => [{ scenario_id: 'bad_deploy', title: 'Bad Deployment', description: 'd', expected_evidence: [], allowed_actions: [], forbidden_actions: [] }],
        });
      }
      if (url.includes('/api/health')) {
        return Promise.resolve({ ok: true, json: async () => ({ status: 'ok', llm_mode: 'replay' }) });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <RunLab />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const faultSelect = await screen.findByRole('combobox');
    fireEvent.change(faultSelect, { target: { value: 'none' } });
    expect(screen.getByRole('button', { name: /Run Faulted Experiment/i })).toBeDisabled();

    const seedCountInput = screen.getByLabelText(/Seeds per cell/i);
    expect(seedCountInput).toBeInTheDocument();
  });

  it('TraceDiagnosis disables Auto-harden button on already PASSED run', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/diagnose/')) {
        return Promise.resolve({ ok: true, json: async () => ({ observed_facts: [], inferred_explanation: '', root_cause: '', missing_evidence: [], recommendations: [] }) });
      }
      if (url.includes('/api/runs/')) return Promise.resolve({ ok: true, json: async () => passedRun });
      if (url.includes('/api/runs')) return Promise.resolve({ ok: true, json: async () => [passedRun] });
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={['/trace?runId=run_pass_1']}>
          <TraceDiagnosis />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Auto-harden policy and verify/i })).toBeDisabled();
    });
  });

  it('Overview does not flash "No runs yet" while runs are still loading and shows Load more when 50 rows returned', async () => {
    // Pending runs fetch -> must not show "No runs yet"
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/metrics')) {
        return Promise.resolve({ ok: true, json: async () => ({ aggregates: { total_runs: 60 }, reliability_matrix: {}, baseline_vs_faulted: { overall: { baseline: { rate: 1, total: 1, passed: 1 }, faulted: { rate: 1, total: 1, passed: 1 } } } }) });
      }
      if (url.includes('/api/matrix/batches')) return Promise.resolve({ ok: true, json: async () => [] });
      return new Promise(() => {});
    });

    const { unmount } = render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.queryByText('No runs yet')).not.toBeInTheDocument();
    unmount();

    // 50 rows returned -> Load more button appears
    const fifty = Array.from({ length: 50 }, (_, i) => ({ ...passedRun, id: `run_p_${i}` }));
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/metrics')) {
        return Promise.resolve({ ok: true, json: async () => ({ aggregates: { total_runs: 60 }, reliability_matrix: {}, baseline_vs_faulted: { overall: { baseline: { rate: 1, total: 1, passed: 1 }, faulted: { rate: 1, total: 1, passed: 1 } } } }) });
      }
      if (url.includes('/api/matrix/batches')) return Promise.resolve({ ok: true, json: async () => [] });
      if (url.includes('/api/runs')) return Promise.resolve({ ok: true, json: async () => fifty });
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByRole('button', { name: /Load more/i })).toBeInTheDocument();
  });

  it('InsightsExport keeps previous prediction visible while refetching on input change (no abrupt unmount)', async () => {
    let callCount = 0;
    let resolveSecond!: (v: any) => void;
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/predictor/predict')) {
        callCount += 1;
        if (callCount === 1) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              failure_risk_probability: 0.42,
              risk_level: 'MEDIUM',
              contributing_factors: ['Initial factor'],
              model_estimate_probability: 0.42,
              model_risk_level: 'MEDIUM',
              simulated_check_failures: 4,
              simulated_check_total: 10,
              simulated_check_formatted: '4/10 (40%)',
            }),
          });
        }
        return new Promise((resolve) => {
          resolveSecond = resolve;
        });
      }
      if (url.includes('/api/runs')) return Promise.resolve({ ok: true, json: async () => [] });
      if (url.includes('/api/report')) return Promise.resolve({ ok: true, json: async () => null });
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <InsightsExport />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Initial factor')).toBeInTheDocument();
    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: 'healthy_service' } });

    // Previous result stays mounted while new request is in flight!
    await waitFor(() => {
      expect(callCount).toBe(2);
    });
    expect(screen.getByText('Initial factor')).toBeInTheDocument();
    resolveSecond({
      ok: true,
      json: async () => ({
        failure_risk_probability: 0.1,
        risk_level: 'LOW',
        contributing_factors: ['Updated factor'],
        model_estimate_probability: 0.1,
        model_risk_level: 'LOW',
        simulated_check_failures: 1,
        simulated_check_total: 10,
        simulated_check_formatted: '1/10 (10%)',
      }),
    });
    expect(await screen.findByText('Updated factor')).toBeInTheDocument();
  });
});
