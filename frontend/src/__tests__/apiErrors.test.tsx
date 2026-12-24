import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError, createRun } from '../api';

describe('API timeout error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a clear timeout message on non-JSON 504 responses', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 504,
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    });

    await expect(
      createRun({ scenario_id: 'healthy_service', agent_type: 'llm-live', seed: 42 })
    ).rejects.toMatchObject({
      status: 504,
      message: expect.stringMatching(/timed out/i),
    });
  });

  it('preserves JSON detail when backend provides it', async () => {
    // @ts-ignore
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ detail: 'no recording' }),
    });

    try {
      await createRun({ scenario_id: 'unfixable_rollback', agent_type: 'llm-replay', seed: 42 });
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(400);
      expect((err as ApiError).message).toBe('no recording');
    }
  });
});
