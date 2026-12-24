import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TraceDiagnosis } from '../pages/TraceDiagnosis';
import { AdminTokenProvider } from '../components/AdminTokenContext';
import { formatEventSentence, getFailureClassLabel, getVerdictLabel } from '../lib/labels';
import * as api from '../api';

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api');
  return {
    ...actual,
    fetchRuns: vi.fn(),
    fetchRun: vi.fn(),
    diagnoseRun: vi.fn(),
  };
});

describe('Live LLM Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('formats live LLM labels and finish reasons cleanly without raw codes', () => {
    expect(getVerdictLabel('NOT_COMPLETED')).toBe('Not completed');
    expect(getFailureClassLabel('AGENT_ERROR')).toBe('Live model error');
    expect(
      formatEventSentence({
        type: 'final_answer',
        details: { finish_reason: 'LLM_ERROR: upstream_request_failed' },
      })
    ).toBe('Run stopped: Upstream model request failed after retries');
    expect(
      formatEventSentence({
        type: 'final_answer',
        details: { finish_reason: 'RATE_LIMIT_EXCEEDED' },
      })
    ).toBe('Run stopped: Rate limit exceeded (provider quota reached)');
  });

  it('disables shrink and auto-harden on 0-fault llm-live NOT_COMPLETED runs and hides raw verdict in dropdown', async () => {
    const liveRun: any = {
      id: 'run_live_1',
      timestamp: '2026-12-24T12:00:00Z',
      scenario_id: 'bad_deploy',
      agent_type: 'llm-live',
      seed: 42,
      fault_schedule: [],
      policy_config: {
        max_retries: 3,
        validate_schema: true,
        treat_output_as_data: true,
        verify_postconditions: true,
      },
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
        failure_reasons: ['Agent did not complete: upstream model request failed'],
      },
      metrics: {
        tool_calls: 0,
        tool_errors: 0,
        faults_encountered: 0,
        faults_recovered: 0,
        execution_time_ms: 1200,
      },
      trace: [
        {
          event_id: 'E01',
          step_index: 1,
          timestamp: '2026-12-24T12:00:00Z',
          type: 'final_answer',
          details: { finish_reason: 'LLM_ERROR: upstream_request_failed' },
        },
      ],
    };

    (api.fetchRuns as any).mockResolvedValue([liveRun]);
    (api.fetchRun as any).mockResolvedValue(liveRun);
    (api.diagnoseRun as any).mockResolvedValue({
      observed_facts: [],
      inferred_explanation: 'Upstream model failed.',
      root_cause: 'Upstream model request failed before run completed',
      missing_evidence: [],
      recommendations: ['Retry later.'],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AdminTokenProvider>
          <MemoryRouter initialEntries={['/trace?runId=run_live_1']}>
            <Routes>
              <Route path="/trace" element={<TraceDiagnosis />} />
            </Routes>
          </MemoryRouter>
        </AdminTokenProvider>
      </QueryClientProvider>
    );

    const shrinkBtn = await screen.findByRole('button', { name: /Find minimal fault set/i });
    const hardenBtn = await screen.findByRole('button', { name: /Auto-harden policy and verify/i });

    await waitFor(() => {
      expect(shrinkBtn).toBeDisabled();
      expect(hardenBtn).toBeDisabled();
    });

    expect(screen.getByRole('option', { name: /RUN-LIVE-1 \(Bad deployment - Not completed\)/i })).toBeInTheDocument();
    expect(screen.queryByText(/NOT_COMPLETED/)).not.toBeInTheDocument();
    expect(screen.getByText(/Run stopped: Upstream model request failed after retries/i)).toBeInTheDocument();
    expect(screen.getByText(/Live model error/i)).toBeInTheDocument();
  });
});
