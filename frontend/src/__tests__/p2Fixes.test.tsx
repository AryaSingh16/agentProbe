import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { AppContent } from '../App';

describe('P2 Fixes: Modals & accessibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok', llm_mode: 'replay' }) });
  });

  it('About modal has a single Close button, role=dialog, and closes on Escape', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AppContent />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByTitle('About AgentProbe'));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();

    // Only one close button inside About modal (no duplicate X + Close)
    const closeButtons = dialog.querySelectorAll('button');
    expect(closeButtons.length).toBe(1);
    expect(closeButtons[0].getAttribute('aria-label')).toBe('Close');

    // Escape closes it
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Backdrop click closes it
    fireEvent.click(screen.getByTitle('About AgentProbe'));
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
