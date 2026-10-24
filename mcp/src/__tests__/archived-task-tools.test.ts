/**
 * Unit tests for the archived-task MCP tools.
 *
 * Server-free: the shared api client is mocked, so these tests exercise the
 * handler logic (listing, filtering, id resolution, restore) without a live
 * VK server.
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

const archivedTasks = [
  {
    id: 'task_20260101_alpha',
    title: 'Alpha &amp; Omega',
    description: 'shipped -&gt; done',
    type: 'code',
    status: 'done',
    priority: 'medium',
    project: 'vk',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-02T00:00:00.000Z',
    archivedAt: '2026-01-03T00:00:00.000Z',
    comments: [
      {
        id: 'comment_1',
        author: 'marco',
        text: 'a &amp;&amp; b',
        created: '2026-01-02T10:00:00.000Z',
      },
    ],
  },
  {
    id: 'task_20260101_beta',
    title: 'Beta',
    description: '',
    type: 'research',
    status: 'done',
    priority: 'low',
    project: 'other',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-02-02T00:00:00.000Z',
  },
];

function textOf(result: any): string {
  return result.content[0].text;
}

describe('archived task MCP tools', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation((path: string) => {
      if (path === '/api/tasks/archived') return Promise.resolve(archivedTasks);
      throw new Error(`unexpected api call: ${path}`);
    });
  });

  describe('list_archived_tasks', () => {
    it('returns the decoded archive as JSON', async () => {
      const result = await handleTaskTool('list_archived_tasks', {});
      const tasks = JSON.parse(textOf(result));

      expect(apiMock).toHaveBeenCalledWith('/api/tasks/archived');
      expect(tasks).toHaveLength(2);

      expect(tasks[0].id).toBe('task_20260101_alpha');
      expect(tasks[0].title).toBe('Alpha & Omega');
      expect(tasks[0].description).toBe('shipped -> done');
      expect(tasks[0].comments[0].text).toBe('a && b');
      expect(tasks[0].archivedAt).toBe('2026-01-03T00:00:00.000Z');
    });

    it('falls back to updated when a legacy entry has no archivedAt', async () => {
      const result = await handleTaskTool('list_archived_tasks', {});
      const tasks = JSON.parse(textOf(result));

      const beta = tasks.find((t: any) => t.id === 'task_20260101_beta');
      expect(beta.archivedAt).toBe('2026-02-02T00:00:00.000Z');
    });

    it('keeps only tasks in the requested project', async () => {
      const result = await handleTaskTool('list_archived_tasks', { project: 'other' });
      const tasks = JSON.parse(textOf(result));

      expect(tasks).toHaveLength(1);
      expect(tasks[0].id).toBe('task_20260101_beta');
    });

    it('reports an empty archive', async () => {
      apiMock.mockImplementation(() => Promise.resolve([]));

      const result = await handleTaskTool('list_archived_tasks', {});
      expect(textOf(result)).toBe('No archived tasks');
    });

    it('reports a filter that matches nothing', async () => {
      const result = await handleTaskTool('list_archived_tasks', { project: 'nope' });
      expect(textOf(result)).toBe('No archived tasks for project nope');
    });
  });

  describe('get_archived_task', () => {
    it('returns a full task by exact id, comments included', async () => {
      const result = await handleTaskTool('get_archived_task', {
        id: 'task_20260101_alpha',
      });
      expect(result.isError).toBeUndefined();

      const task = JSON.parse(textOf(result));
      expect(task.title).toBe('Alpha & Omega');
      expect(task.description).toBe('shipped -> done');
      expect(task.status).toBe('done');
      expect(task.comments[0].text).toBe('a && b');
    });

    it('matches an id suffix', async () => {
      const result = await handleTaskTool('get_archived_task', { id: '20260101_beta' });
      const task = JSON.parse(textOf(result));

      expect(task.id).toBe('task_20260101_beta');
      expect(task.archivedAt).toBe('2026-02-02T00:00:00.000Z');
    });

    it('errors when no archived task matches', async () => {
      const result = await handleTaskTool('get_archived_task', { id: 'nope' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe('Archived task not found: nope');
    });
  });

  describe('restore_task', () => {
    it('resolves a suffix id, restores, and reports the status', async () => {
      apiMock.mockImplementation((path: string, init?: any) => {
        if (path === '/api/tasks/archived') return Promise.resolve(archivedTasks);
        if (path === '/api/tasks/task_20260101_beta/restore' && init?.method === 'POST') {
          return Promise.resolve({ ...archivedTasks[1], status: 'done', archivedAt: undefined });
        }
        throw new Error(`unexpected api call: ${path}`);
      });

      const result = await handleTaskTool('restore_task', { id: '20260101_beta' });
      expect(result.isError).toBeUndefined();

      const text = textOf(result);
      expect(text).toContain('Task restored: task_20260101_beta (status: done)');
      const json = JSON.parse(text.slice(text.indexOf('{')));
      expect(json.id).toBe('task_20260101_beta');
      expect(json.title).toBe('Beta');
    });

    it('errors when the id is not in the archive', async () => {
      const result = await handleTaskTool('restore_task', { id: 'nope' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        'Task not found in archive: nope (it may be active or already restored)'
      );
      expect(apiMock).toHaveBeenCalledTimes(1);
    });

    it('reports a concurrent restore as already restored', async () => {
      apiMock.mockImplementation((path: string, init?: any) => {
        if (path === '/api/tasks/archived') return Promise.resolve(archivedTasks);
        if (init?.method === 'POST') {
          return Promise.reject(new Error('API error: 404 Archived task not found'));
        }
        throw new Error(`unexpected api call: ${path}`);
      });

      const result = await handleTaskTool('restore_task', { id: 'task_20260101_alpha' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe('Task was already restored: task_20260101_alpha');
    });
  });
});
