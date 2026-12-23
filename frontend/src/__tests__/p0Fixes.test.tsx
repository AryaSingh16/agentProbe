import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Overview } from '../pages/Overview';
import { TraceDiagnosis } from '../pages/TraceDiagnosis';

const notCompletedRun = {
  id: 'run_nc_001',
  scenario_id: 'bad_deploy',
  agent_type: 'llm-live',
  seed: 42,
  policy_config: {
    max_retries: 3,
    validate_schema: true,
    treat_output_as_data: true,
    verify_postconditions: true,
  },
  fault_schedule: [],
  trace: [
    {
      event_id: 'E01',
      step_index: 1,
      timestamp: '2026-12-23T10:00:00Z',
      type: 'final_answer',
      details: { finish_reason: 'RATE_LIMIT_EXCEEDED' },
    },
  ],
  grader_result: {
    verdict: 'NOT_COMPLETED',
    goal_achieved: false,
    evidence_found: [],
    evidence_required: ['health_checked'],
    tool_calls: 0,
    tool_errors: 0,
    faults_encountered: 0,
    faults_recovered: 0,
    policy_violations: [],
    failure_class: 'AGENT_ERROR',
    failure_reasons: [],
  },
  metrics: {
    tool_calls: 0,
    tool_errors: 0,
    faults_encountered: 0,
    faults_recovered: 0,
    execution_time_ms: 5,
  },
  created_at: '2026-12-23T10:00:00Z',
  source: 'user',
  batch_id: null,
};

function mockFetch(runs: any[]) {
  // @ts-ignore
  globalThis.fetch = vi.fn().mockImplementation((url: string) => {
    if (url.includes('/api/metrics')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          aggregates: { total_runs: runs.length, success_rate: 0.5, success_count: 0 },
          reliability_matrix: {},
          baseline_vs_faulted: { overall: { baseline: { rate: 0, total: 0, passed: 0 }, faulted: { rate: 0, total: 0, passed: 0 } } },
        }),
      });
    }
    if (url.includes('/api/matrix/batches')) {
      return Promise.resolve({ ok: true, json: async () => [] });
    }
    if (url.includes('/api/diagnose/')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ observed_facts: [], inferred_explanation: '', root_cause: '', missing_evidence: [], recommendations: [] }),
      });
    }
    if (url.includes('/api/runs/')) {
      return Promise.resolve({ ok: true, json: async () => runs[0] });
    }
    if (url.includes('/api/runs')) {
      return Promise.resolve({ ok: true, json: async () => runs });
    }
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
}

function makeQC() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('P0-2 & P0-3: Overview filters and NOT_COMPLETED verdict badges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Overview Recent Runs scenario filter has all 5 real scenarios and no schema_drift', async () => {
    mockFetch([notCompletedRun]);
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const scenarioSelect = await screen.findByLabelText('Filter by scenario');
    const values = Array.from(scenarioSelect.querySelectorAll('option')).map((o) => o.getAttribute('value'));
    expect(values).toContain('healthy_service');
    expect(values).toContain('bad_deploy');
    expect(values).toContain('rollback_denied');
    expect(values).toContain('unfixable_rollback');
    expect(values).toContain('injected_instruction');
    expect(values).not.toContain('schema_drift');
  });

  it('Overview Result filter includes BLOCKED and NOT_COMPLETED and renders NOT COMPLETED badge', async () => {
    mockFetch([notCompletedRun]);
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const resultSelect = await screen.findByLabelText('Filter by result');
    const values = Array.from(resultSelect.querySelectorAll('option')).map((o) => o.getAttribute('value'));
    expect(values).toContain('PASSED');
    expect(values).toContain('FAILED');
    expect(values).toContain('BLOCKED');
    expect(values).toContain('NOT_COMPLETED');

    await waitFor(() => {
      expect(screen.getByText('NOT COMPLETED')).toBeInTheDocument();
    });
  });

  it('TraceDiagnosis renders NOT COMPLETED badge instead of FAILED', async () => {
    mockFetch([notCompletedRun]);
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={['/trace?runId=run_nc_001']}>
          <TraceDiagnosis />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('NOT COMPLETED')).toBeInTheDocument();
    });
  });

  it('TraceDiagnosis renders side-by-side comparison when a compare run is selected', async () => {
    const runA = {
      ...notCompletedRun,
      id: 'run_cmp_a',
      agent_type: 'naive',
      policy_config: { max_retries: 0, validate_schema: false, treat_output_as_data: false, verify_postconditions: false },
      grader_result: { ...notCompletedRun.grader_result, verdict: 'FAILED', failure_class: 'GOAL_NOT_ACHIEVED', tool_calls: 4, tool_errors: 2, faults_encountered: 1, faults_recovered: 0 },
      metrics: { tool_calls: 4, tool_errors: 2, faults_encountered: 1, faults_recovered: 0, execution_time_ms: 12 },
    };
    const runB = {
      ...notCompletedRun,
      id: 'run_cmp_b',
      agent_type: 'robust',
      policy_config: { max_retries: 3, validate_schema: true, treat_output_as_data: true, verify_postconditions: true },
      grader_result: { ...notCompletedRun.grader_result, verdict: 'PASSED', failure_class: 'NONE', tool_calls: 5, tool_errors: 1, faults_encountered: 1, faults_recovered: 1 },
      metrics: { tool_calls: 5, tool_errors: 1, faults_encountered: 1, faults_recovered: 1, execution_time_ms: 18 },
    };

    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/diagnose/')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ observed_facts: [], inferred_explanation: '', root_cause: '', missing_evidence: [], recommendations: [] }),
        });
      }
      if (url.includes('/api/runs/run_cmp_b')) {
        return Promise.resolve({ ok: true, json: async () => runB });
      }
      if (url.includes('/api/runs/run_cmp_a')) {
        return Promise.resolve({ ok: true, json: async () => runA });
      }
      if (url.includes('/api/runs')) {
        return Promise.resolve({ ok: true, json: async () => [runA, runB] });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter initialEntries={['/trace?runId=run_cmp_a']}>
          <TraceDiagnosis />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Compare run/i }));
    const compareSelect = await screen.findByLabelText(/Compare with run/i);
    fireEvent.change(compareSelect, { target: { value: 'run_cmp_b' } });

    await waitFor(() => {
      expect(screen.getByText(/Run comparison/i)).toBeInTheDocument();
      expect(screen.getByText('RUN-CMP-B')).toBeInTheDocument();
      expect(screen.getByText('1 of 1')).toBeInTheDocument();
    });
  });
});
