import { findTask as sharedFindTask } from '@veritas-kanban/shared';
import type { Task } from '@veritas-kanban/shared';
import { api } from './api.js';

/**
 * Find task by ID (supports partial matching on ID suffix), using mcp's
 * timed API client so a hung call cannot stall the endpoint.
 * @param id - Full or partial task ID
 * @returns Task if found, null otherwise
 */
export function findTask(id: string): Promise<Task | null> {
  return sharedFindTask(id, api);
}
