import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Overview } from '../pages/Overview';
import { RunLab } from '../pages/RunLab';
import { TraceDiagnosis } from '../pages/TraceDiagnosis';
import { InsightsExport } from '../pages/InsightsExport';

function makeQC() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

describe('ErrorBoundary and Page Loading/Error States', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ErrorBoundary catches render errors and displays fallback UI', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken: React.FC = () => {
      throw new Error('Boom');
    };
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>
    );
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reload/i })).toBeInTheDocument();
    spy.mockRestore();
  });

  it('Overview shows loading then error state with retry on fetch failure', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Loading overview/i)).toBeInTheDocument();

    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ detail: 'Server error' }) });
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await waitFor(() => {
      expect(screen.getByText(/Unable to load overview data/i)).toBeInTheDocument();
    });
  });

  it('RunLab shows loading then error state on scenarios fetch failure', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <RunLab />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Loading scenarios/i)).toBeInTheDocument();

    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ detail: 'Server error' }) });
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <RunLab />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await waitFor(() => {
      expect(screen.getByText(/Unable to load scenarios/i)).toBeInTheDocument();
    });
  });

  it('TraceDiagnosis shows loading then error state on runs fetch failure', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <TraceDiagnosis />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Loading traces/i)).toBeInTheDocument();

    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ detail: 'Server error' }) });
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <TraceDiagnosis />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await waitFor(() => {
      expect(screen.getByText(/Unable to load runs/i)).toBeInTheDocument();
    });
  });

  it('InsightsExport shows error state when risk estimator or report fails', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ detail: 'Server error' }) });
    render(
      <QueryClientProvider client={makeQC()}>
        <MemoryRouter>
          <InsightsExport />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await waitFor(() => {
      expect(screen.getByText(/Unable to calculate risk estimate/i)).toBeInTheDocument();
      expect(screen.getByText(/Unable to load reliability report/i)).toBeInTheDocument();
    });
  });
});
