/**
 * Unit tests for per-request timeout signaling in the MCP API layer.
 *
 * Server-free: global fetch is stubbed, so the captured `init` is inspected
 * without a live VK server.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createApiClient } from '@veritas-kanban/shared';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('../utils/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/api.js')>();

  return {
    ...actual,
    api: (...args: unknown[]) => apiMock(...args),
  };
});

import { findTask } from '../utils/find.js';
import { handleSummaryTool } from '../tools/summary.js';

const fetchMock = vi.fn();

function okResponse(body: unknown = { success: true, data: [] }) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function capturedInit(call = 0): RequestInit {
  return fetchMock.mock.calls[call][1] as RequestInit;
}

describe('api client timeout signaling', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies a timeout signal when timeoutMs is configured', async () => {
    const client = createApiClient('http://x', 'k', { timeoutMs: 100 });

    await client('/api/tasks');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedInit().signal).toBeInstanceOf(AbortSignal);
  });

  it('preserves a caller-provided signal when no timeout is configured', async () => {
    const controller = new AbortController();
    const client = createApiClient('http://x', 'k');

    await client('/api/tasks', { signal: controller.signal });

    expect(capturedInit().signal).toBe(controller.signal);
  });

  it('combines a caller signal with the timeout signal', async () => {
    const controller = new AbortController();
    const client = createApiClient('http://x', 'k', { timeoutMs: 100 });

    await client('/api/tasks', { signal: controller.signal });

    const signal = capturedInit().signal;
    expect(signal).not.toBe(controller.signal);
    expect(signal).toBeInstanceOf(AbortSignal);

    const combined = signal as AbortSignal;
    expect(combined.aborted).toBe(false);
    controller.abort();
    expect(combined.aborted).toBe(true);
  });

  it('routes findTask through the mcp api client', async () => {
    apiMock.mockResolvedValue([
      { id: 'task_1', title: 'one' },
      { id: 'task_2', title: 'two' },
    ]);

    const task = await findTask('task_2');

    expect(apiMock).toHaveBeenCalledWith('/api/tasks');
    expect(task?.id).toBe('task_2');
  });

  it('bounds the exported mcp api client with an AbortSignal', async () => {
    const { api: realApi } =
      await vi.importActual<typeof import('../utils/api.js')>('../utils/api.js');

    await realApi('/api/tasks');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(capturedInit().signal).toBeInstanceOf(AbortSignal);
  });

  it('bounds the get_memory_summary fetch with an AbortSignal', async () => {
    const result = await handleSummaryTool('get_memory_summary', { hours: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/summary/memory?hours=1');
    expect(capturedInit().signal).toBeInstanceOf(AbortSignal);
    expect(result.content[0].text).toBe(JSON.stringify({ success: true, data: [] }));
  });
});
