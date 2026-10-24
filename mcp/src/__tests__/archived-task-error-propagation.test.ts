/**
 * Validation test: restore_task must rethrow API errors that do not indicate
 * a "not found" archive miss, so genuine server failures are not masked as
 * "Task was already restored".
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('@veritas-kanban/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    api: (...args: unknown[]) => apiMock(...args),
  };
});

import { handleTaskTool } from '../tools/tasks.js';

describe('restore_task error propagation', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation((path: string, init?: any) => {
      if (path === '/api/tasks/archived') {
        return Promise.resolve([
          {
            id: 'task_20260101_alpha',
            title: 'Alpha',
            description: '',
            type: 'code',
            status: 'done',
            priority: 'medium',
            created: '2026-01-01T00:00:00.000Z',
            updated: '2026-01-02T00:00:00.000Z',
          },
        ]);
      }
      if (init?.method === 'POST') {
        return Promise.reject(new Error('API error: 500 Internal Server Error'));
      }
      throw new Error(`unexpected api call: ${path}`);
    });
  });

  it('rethrows API errors that are not "not found"', async () => {
    await expect(handleTaskTool('restore_task', { id: 'task_20260101_alpha' })).rejects.toThrow(
      '500 Internal Server Error'
    );
  });

  it('rethrows list failures instead of reporting the archive as empty', async () => {
    apiMock.mockImplementation(() => Promise.reject(new Error('API error: 503 unavailable')));

    await expect(handleTaskTool('list_archived_tasks', {})).rejects.toThrow('503 unavailable');
    await expect(
      handleTaskTool('get_archived_task', { id: 'task_20260101_alpha' })
    ).rejects.toThrow('503 unavailable');
  });
});
