#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import {
  INTERNAL_ERROR,
  INVALID_PARAMS,
  ProtocolError,
  ResourceNotFoundError,
  Server,
  type Tool,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

// Import utilities
import { api } from './utils/api.js';
import { findTask } from './utils/find.js';
import { Task } from './utils/types.js';

// Import tool modules
import { taskTools, handleTaskTool } from './tools/tasks.js';
import { agentTools, handleAgentTool } from './tools/agents.js';
import { automationTools, handleAutomationTool } from './tools/automation.js';
import { notificationTools, handleNotificationTool } from './tools/notifications.js';
import { summaryTools, handleSummaryTool } from './tools/summary.js';
import { sprintTools, handleSprintTool } from './tools/sprints.js';
import { commentTools, handleCommentTool } from './tools/comments.js';
import { projectTools, handleProjectTool } from './tools/projects.js';

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf-8')
) as { version?: string };

// Combine all tools
const allTools = [
  ...taskTools,
  ...agentTools,
  ...automationTools,
  ...notificationTools,
  ...summaryTools,
  ...sprintTools,
  ...commentTools,
  ...projectTools,
];

/**
 * Re-throw a VK failure from a resource handler as a protocol error. The SDK
 * copies a thrown error's numeric `code` onto the wire, and a fetch timeout is
 * a DOMException with code 23; anything that is not already a v2 protocol error
 * becomes Internal Error, with its message preserved.
 */
function asProtocolError(error: unknown): ProtocolError {
  if (error instanceof ProtocolError) {
    return error;
  }

  return new ProtocolError(INTERNAL_ERROR, error instanceof Error ? error.message : String(error));
}

/** VK task list for the resource handlers, with VK failures mapped to a protocol code. */
async function fetchResourceTasks(): Promise<Task[]> {
  try {
    return await api<Task[]>('/api/tasks');
  } catch (error) {
    throw asProtocolError(error);
  }
}

// Create MCP server
function buildServer(): Server {
  const server = new Server(
    {
      name: 'veritas-kanban',
      version: packageJson.version ?? '0.0.0',
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    }
  );

  // List available tools
  server.setRequestHandler('tools/list', async () => {
    return {
      // The tool modules keep hand-written JSON Schema literals whose `type`
      // widens to `string`; v2 types the literal as `'object'`.
      tools: allTools as unknown as Tool[],
    };
  });

  // Handle tool calls
  server.setRequestHandler('tools/call', async (request) => {
    const { name, arguments: args } = request.params;

    try {
      // Route to appropriate handler
      if (taskTools.some((t) => t.name === name)) {
        return await handleTaskTool(name, args);
      }
      if (agentTools.some((t) => t.name === name)) {
        return await handleAgentTool(name, args);
      }
      if (automationTools.some((t) => t.name === name)) {
        return await handleAutomationTool(name, args);
      }
      if (notificationTools.some((t) => t.name === name)) {
        return await handleNotificationTool(name, args);
      }
      if (summaryTools.some((t) => t.name === name)) {
        return await handleSummaryTool(name, args);
      }
      if (sprintTools.some((t) => t.name === name)) {
        return await handleSprintTool(name, args);
      }
      if (commentTools.some((t) => t.name === name)) {
        return await handleCommentTool(name, args);
      }
      if (projectTools.some((t) => t.name === name)) {
        return await handleProjectTool(name, args);
      }
    } catch (error) {
      return {
        content: [
          {
            type: 'text',
            text: `Error: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }

    // An unknown tool name is Invalid Params, the SDK's own convention; it also
    // signals clients with a stale catalog to refresh it.
    throw new ProtocolError(INVALID_PARAMS, `Unknown tool: ${name}`);
  });

  // List available resources
  server.setRequestHandler('resources/list', async () => {
    const tasks = await fetchResourceTasks();

    return {
      resources: [
        {
          uri: 'kanban://tasks',
          name: 'All Tasks',
          description: 'List of all tasks in Veritas Kanban',
          mimeType: 'application/json',
        },
        {
          uri: 'kanban://tasks/active',
          name: 'Active Tasks',
          description: 'Tasks that are in-progress or in review',
          mimeType: 'application/json',
        },
        ...tasks.map((task) => ({
          uri: `kanban://task/${task.id}`,
          name: task.title,
          description: `${task.type} task - ${task.status} - ${task.project || 'no project'}`,
          mimeType: 'application/json',
        })),
      ],
    };
  });

  // Read resource content
  server.setRequestHandler('resources/read', async (request) => {
    const { uri } = request.params;

    if (uri === 'kanban://tasks') {
      const tasks = await fetchResourceTasks();
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(tasks, null, 2),
          },
        ],
      };
    }

    if (uri === 'kanban://tasks/active') {
      const tasks = await fetchResourceTasks();
      const active = tasks.filter((t) => t.status === 'in-progress' || t.status === 'blocked');
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(active, null, 2),
          },
        ],
      };
    }

    if (uri.startsWith('kanban://task/')) {
      const id = uri.replace('kanban://task/', '');
      let task: Task | null;
      try {
        task = await findTask(id);
      } catch (error) {
        throw asProtocolError(error);
      }

      if (!task) {
        throw new ResourceNotFoundError(uri, `Task not found: ${id}`);
      }

      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(task, null, 2),
          },
        ],
      };
    }

    throw new ResourceNotFoundError(uri);
  });

  return server;
}

// Serve modern-only: legacy 2025-era openings are answered with
// unsupported-protocol-version (-32022) and the connection stays open for a
// modern opening.
serveStdio(() => buildServer(), {
  legacy: 'reject',
  onerror: (error) => console.error(error),
});

console.error('Veritas Kanban MCP server running on stdio');
