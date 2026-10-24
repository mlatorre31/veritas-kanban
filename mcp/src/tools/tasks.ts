import { z } from 'zod';
import { api } from '../utils/api.js';
import { findTask } from '../utils/find.js';
import { Task } from '../utils/types.js';
import { decodeTaskText } from '../utils/decode.js';

// Tool input schemas
const ListTasksSchema = z.object({
  status: z.enum(['todo', 'in-progress', 'blocked', 'done']).optional(),
  type: z.enum(['code', 'research', 'content', 'automation']).optional(),
  project: z.string().optional(),
  sprint: z.string().optional(),
});

const CreateTaskSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  type: z.enum(['code', 'research', 'content', 'automation']).default('code'),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  project: z.string().optional(),
  sprint: z.string().optional(),
});

const UpdateTaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
  status: z.enum(['todo', 'in-progress', 'blocked', 'done']).optional(),
  type: z.enum(['code', 'research', 'content', 'automation']).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  project: z.string().optional(),
  sprint: z.string().optional(),
});

const TaskIdSchema = z.object({
  id: z.string().min(1),
});

const ListArchivedTasksSchema = z.object({
  project: z.string().optional(),
});

/** Resolve an archived task by exact id or id suffix (same semantics as findTask). */
function findArchivedTask(tasks: Task[], id: string): Task | undefined {
  return tasks.find((t) => t.id === id || t.id.endsWith(id));
}

export const taskTools = [
  {
    name: 'list_tasks',
    description: 'List all tasks in Veritas Kanban. Can filter by status, type, or project.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['todo', 'in-progress', 'blocked', 'done'],
          description: 'Filter by task status',
        },
        type: {
          type: 'string',
          enum: ['code', 'research', 'content', 'automation'],
          description: 'Filter by task type',
        },
        project: {
          type: 'string',
          description: 'Filter by project name',
        },
        sprint: {
          type: 'string',
          description: 'Filter by sprint ID',
        },
      },
    },
  },
  {
    name: 'get_task',
    description: 'Get details of a specific task by ID (supports partial ID matching)',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Task ID or partial ID (last 6+ characters)',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'create_task',
    description: 'Create a new task in Veritas Kanban',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Task title',
        },
        description: {
          type: 'string',
          description: 'Task description',
        },
        type: {
          type: 'string',
          enum: ['code', 'research', 'content', 'automation'],
          description: 'Task type (default: code)',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'Task priority (default: medium)',
        },
        project: {
          type: 'string',
          description: 'Project name',
        },
        sprint: {
          type: 'string',
          description: 'Sprint ID',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update an existing task',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Task ID or partial ID',
        },
        title: {
          type: 'string',
          description: 'New title',
        },
        description: {
          type: 'string',
          description: 'New description',
        },
        status: {
          type: 'string',
          enum: ['todo', 'in-progress', 'blocked', 'done'],
          description: 'New status',
        },
        type: {
          type: 'string',
          enum: ['code', 'research', 'content', 'automation'],
          description: 'New type',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'New priority',
        },
        project: {
          type: 'string',
          description: 'New project',
        },
        sprint: {
          type: 'string',
          description: 'New sprint ID',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'archive_task',
    description: 'Archive a completed task',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Task ID or partial ID',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a task permanently',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Task ID or partial ID',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_archived_tasks',
    description: 'List archived tasks in Veritas Kanban. Can be filtered by project.',
    inputSchema: {
      type: 'object',
      properties: {
        project: {
          type: 'string',
          description: 'Filter by project name',
        },
      },
    },
  },
  {
    name: 'get_archived_task',
    description:
      'Get full details of an archived task by ID, including its comments (supports partial ID matching)',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Task ID or partial ID (last 6+ characters)',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'restore_task',
    description: 'Restore an archived task back to the active board (status becomes done)',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Task ID or partial ID (last 6+ characters)',
        },
      },
      required: ['id'],
    },
  },
];

export async function handleTaskTool(name: string, args: any): Promise<any> {
  switch (name) {
    case 'list_tasks': {
      const params = ListTasksSchema.parse(args || {});
      let tasks = await api<Task[]>('/api/tasks');

      if (params.status) {
        tasks = tasks.filter((t) => t.status === params.status);
      }
      if (params.type) {
        tasks = tasks.filter((t) => t.type === params.type);
      }
      if (params.project) {
        tasks = tasks.filter((t) => t.project === params.project);
      }
      if (params.sprint) {
        tasks = tasks.filter((t) => t.sprint === params.sprint);
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(tasks.map(decodeTaskText), null, 2),
          },
        ],
      };
    }

    case 'get_task': {
      const { id } = TaskIdSchema.parse(args);
      const task = await findTask(id);

      if (!task) {
        return {
          content: [{ type: 'text', text: `Task not found: ${id}` }],
          isError: true,
        };
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(decodeTaskText(task), null, 2) }],
      };
    }

    case 'create_task': {
      const params = CreateTaskSchema.parse(args);
      const task = await api<Task>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify(params),
      });

      return {
        content: [
          {
            type: 'text',
            text: `Task created: ${task.id}\n${JSON.stringify(decodeTaskText(task), null, 2)}`,
          },
        ],
      };
    }

    case 'update_task': {
      const { id, ...updates } = UpdateTaskSchema.parse(args);
      const task = await findTask(id);

      if (!task) {
        return {
          content: [{ type: 'text', text: `Task not found: ${id}` }],
          isError: true,
        };
      }

      const updated = await api<Task>(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });

      return {
        content: [
          {
            type: 'text',
            text: `Task updated: ${updated.id}\n${JSON.stringify(decodeTaskText(updated), null, 2)}`,
          },
        ],
      };
    }

    case 'archive_task': {
      const { id } = TaskIdSchema.parse(args);
      const task = await findTask(id);

      if (!task) {
        return {
          content: [{ type: 'text', text: `Task not found: ${id}` }],
          isError: true,
        };
      }

      await api(`/api/tasks/${task.id}/archive`, { method: 'POST' });

      return {
        content: [{ type: 'text', text: `Task archived: ${task.id}` }],
      };
    }

    case 'delete_task': {
      const { id } = TaskIdSchema.parse(args);
      const task = await findTask(id);

      if (!task) {
        return {
          content: [{ type: 'text', text: `Task not found: ${id}` }],
          isError: true,
        };
      }

      await api(`/api/tasks/${task.id}`, { method: 'DELETE' });

      return {
        content: [{ type: 'text', text: `Task deleted: ${task.id}` }],
      };
    }

    case 'list_archived_tasks': {
      const params = ListArchivedTasksSchema.parse(args || {});
      let tasks = await api<Task[]>('/api/tasks/archived');

      if (params.project) {
        tasks = tasks.filter((t) => t.project === params.project);

        if (tasks.length === 0) {
          return {
            content: [{ type: 'text', text: `No archived tasks for project ${params.project}` }],
          };
        }
      } else if (tasks.length === 0) {
        return {
          content: [{ type: 'text', text: 'No archived tasks' }],
        };
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              tasks.map((t) => decodeTaskText({ ...t, archivedAt: t.archivedAt ?? t.updated })),
              null,
              2
            ),
          },
        ],
      };
    }

    case 'get_archived_task': {
      const { id } = TaskIdSchema.parse(args);
      const archivedTasks = await api<Task[]>('/api/tasks/archived');
      const task = findArchivedTask(archivedTasks, id);

      if (!task) {
        return {
          content: [{ type: 'text', text: `Archived task not found: ${id}` }],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              decodeTaskText({ ...task, archivedAt: task.archivedAt ?? task.updated }),
              null,
              2
            ),
          },
        ],
      };
    }

    case 'restore_task': {
      const { id } = TaskIdSchema.parse(args);
      // The server restore endpoint matches exact ids only, so resolve first.
      const archivedTasks = await api<Task[]>('/api/tasks/archived');
      const task = findArchivedTask(archivedTasks, id);

      if (!task) {
        return {
          content: [
            {
              type: 'text',
              text: `Task not found in archive: ${id} (it may be active or already restored)`,
            },
          ],
          isError: true,
        };
      }

      let restored: Task;
      try {
        restored = await api<Task>(`/api/tasks/${task.id}/restore`, { method: 'POST' });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/not found/i.test(message)) {
          return {
            content: [{ type: 'text', text: `Task was already restored: ${task.id}` }],
            isError: true,
          };
        }
        throw error;
      }

      return {
        content: [
          {
            type: 'text',
            text: `Task restored: ${task.id} (status: ${restored.status})\n${JSON.stringify(decodeTaskText(restored), null, 2)}`,
          },
        ],
      };
    }

    default:
      throw new Error(`Unknown task tool: ${name}`);
  }
}
