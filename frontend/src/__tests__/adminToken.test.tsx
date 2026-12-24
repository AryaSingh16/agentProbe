import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { AdminTokenProvider } from '../components/AdminTokenContext';
import { InsightsExport } from '../pages/InsightsExport';

describe('Admin token UI prompt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prompts for admin token on 401 and retries clear history with X-Admin-Token header', async () => {
    const calls: Array<{ url: string; options?: RequestInit }> = [];
    // @ts-ignore
    globalThis.fetch = vi.fn().mockImplementation((url: string, options?: RequestInit) => {
      calls.push({ url, options });
      if (url.includes('/api/history') && options?.method === 'DELETE') {
        const headers = new Headers(options?.headers);
        if (headers.get('X-Admin-Token') === 'my-secret') {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ status: 'ok' }),
          });
        }
        return Promise.resolve({
          ok: false,
          status: 401,
          json: () => Promise.resolve({ detail: 'Invalid or missing admin token.' }),
        });
      }
      if (url.includes('/api/predictor/predict')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              failure_risk_probability: 0.2,
              risk_level: 'LOW',
              contributing_factors: ['Test'],
            }),
        });
      }
      if (url.includes('/api/runs')) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
      }
      if (url.includes('/api/report')) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(null) });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AdminTokenProvider>
            <InsightsExport />
          </AdminTokenProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Trigger clear history flow
    fireEvent.click(await screen.findByRole('button', { name: /Clear All Run History/i }));
    fireEvent.change(screen.getByPlaceholderText('CONFIRM'), { target: { value: 'CONFIRM' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Purge/i }));

    // Expect admin token modal to appear
    const tokenInput = await screen.findByLabelText(/Admin token/i);
    fireEvent.change(tokenInput, { target: { value: 'my-secret' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit token/i }));

    await waitFor(() => {
      const deleteCalls = calls.filter(
        (c) => c.url.includes('/api/history') && c.options?.method === 'DELETE'
      );
      expect(deleteCalls.length).toBeGreaterThanOrEqual(2);
      const lastHeaders = new Headers(deleteCalls[deleteCalls.length - 1].options?.headers);
      expect(lastHeaders.get('X-Admin-Token')).toBe('my-secret');
    });
  });

  it('never references VITE_ADMIN_TOKEN in frontend source', () => {
    // @ts-ignore - Vite import.meta.glob without vite/client ambient types
    const modules = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../__tests__/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const entries = Object.entries(modules);
    expect(entries.length).toBeGreaterThan(0);
    for (const [file, content] of entries) {
      expect(content.includes('VITE_ADMIN_TOKEN'), `Found VITE_ADMIN_TOKEN in ${file}`).toBe(false);
    }
  });
});
