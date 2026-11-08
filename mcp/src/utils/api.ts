import { API_BASE, buildApiHeaders, createApiClient } from '@veritas-kanban/shared';

export { API_BASE, buildApiHeaders, createApiClient };

/**
 * Upper bound for a single VK API request, so a hung call cannot stall the endpoint.
 * Single source of the MCP request timeout: also applied to the raw fetch in
 * `tools/summary.ts`, which bypasses the shared client. `VK_API_TIMEOUT_MS`
 * overrides it so a test can exercise the timeout path without waiting 30s.
 */
export const VK_API_TIMEOUT_MS = Number(process.env.VK_API_TIMEOUT_MS) || 30_000;

/**
 * MCP API client. Matches the shared `api(path, options?)` signature, with a
 * bounded per-request timeout.
 */
export const api = createApiClient(API_BASE, undefined, { timeoutMs: VK_API_TIMEOUT_MS });
