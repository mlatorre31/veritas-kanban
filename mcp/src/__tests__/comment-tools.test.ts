/**
 * Validation tests for add_comment text length. The server rejects comment
 * text over 2000 characters; the MCP handler must reject it locally with an
 * error naming the field and limit, without calling the API.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ZodError } from 'zod';

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }));

vi.mock('../utils/api.js', () => ({
  api: (...args: unknown[]) => apiMock(...args),
}));

import { handleCommentTool } from '../tools/comments.js';

const TASK_ID = 'scratch';
const LIMIT_MESSAGE =
  'text must be at most 2000 characters; split longer reports into two comments';

describe('add_comment validation', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation(() =>
      Promise.resolve({ id: TASK_ID, title: 'Scratch', description: '', comments: [] })
    );
  });

  it('accepts 2000 characters and posts the comment', async () => {
    const text = 'a'.repeat(2000);

    const result = await handleCommentTool('add_comment', { taskId: TASK_ID, text });

    expect(apiMock).toHaveBeenCalledTimes(1);
    const [path, init] = apiMock.mock.calls[0];
    expect(path).toBe('/api/tasks/scratch/comments');
    expect(init?.method).toBe('POST');
    const body = JSON.parse(init?.body as string);
    expect(body.text).toHaveLength(2000);
    expect(result.content[0].text.startsWith(`Comment added to task ${TASK_ID}`)).toBe(true);
  });

  it('rejects 2001 characters locally with a Zod error naming the field and limit', async () => {
    const text = 'a'.repeat(2001);

    const error = await handleCommentTool('add_comment', { taskId: TASK_ID, text }).catch((e) => e);

    expect(error).toBeInstanceOf(ZodError);
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0].path).toEqual(['text']);
    expect(error.issues[0].code).toBe('too_big');
    expect(error.issues[0].maximum).toBe(2000);
    expect(error.issues[0].message).toBe(LIMIT_MESSAGE);
    expect(apiMock).not.toHaveBeenCalled();
  });
});
