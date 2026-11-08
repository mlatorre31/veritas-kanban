#!/usr/bin/env node
/**
 * Live-chain verification for the modern-only (2026-07-28) vk-mcp server.
 *
 * Boots supergateway 4.2.1 in front of the built stdio child and probes the
 * gateway's Streamable HTTP endpoint with raw fetch POSTs: server/discover,
 * tools/list (cache hints), tools/call of list_tasks against real VK data, a
 * legacy initialize (posture check), and GET /healthz.
 *
 * Prerequisites:
 *   - pnpm --filter @veritas-kanban/mcp build
 *   - a live VK server at VK_API_URL (default http://localhost:3001) holding at
 *     least one task, plus the ambient VK_API_KEY when its auth is enabled
 *
 * Usage:
 *   node mcp/scripts/verify-chain.mjs
 *
 * Env: CHAIN_PORT overrides the gateway port (default 8112).
 * Exit code: 0 when every probe passes, 1 otherwise.
 *
 * Guards: the script refuses a port that something else already answers, fails
 * as soon as the gateway exits instead of waiting out the health timeout, stops
 * the gateway on SIGINT/SIGTERM, and bounds every request with a timeout.
 *
 * Two wire facts this script depends on (pinned by the Task 001 spike):
 *   - every 2026-07-28 POST carries mcp-protocol-version, mcp-method, and
 *     mcp-name for tools/call; supergateway rejects a POST without them with
 *     400 -32020 before the child is reached.
 *   - the gateway may answer with a plain JSON body or an SSE `data:` frame,
 *     both with HTTP 200, so every reply is parsed for both shapes.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODERN_VERSION = '2026-07-28';
const PROTOCOL_VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const CLIENT_CAPABILITIES_KEY = 'io.modelcontextprotocol/clientCapabilities';

/** Every fetch is bounded: a stalled endpoint must not outlive the script's own deadlines. */
const HEALTH_TIMEOUT_MS = 10_000;
const RPC_TIMEOUT_MS = 30_000;
const HEALTH_WAIT_MS = 60_000;

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const distEntry = `${repoRoot}mcp/dist/index.js`;
const port = process.env.CHAIN_PORT ?? '8112';
const endpoint = `http://127.0.0.1:${port}/local/mcp`;
const healthUrl = `http://127.0.0.1:${port}/healthz`;

const failures = [];
let nextId = 1;

function log(line = '') {
  process.stdout.write(`${line}\n`);
}

function printJson(label, value) {
  log(`${label} ${JSON.stringify(value, null, 2).replace(/\n/g, '\n  ')}`);
}

function check(label, condition, detail) {
  if (condition) {
    log(`PASS ${label}`);
    return true;
  }
  failures.push(label);
  log(`FAIL ${label}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
  return false;
}

/** Every modern request carries the per-request envelope and its binding headers. */
function modernRequest(method, params = {}) {
  return {
    body: {
      jsonrpc: '2.0',
      id: nextId++,
      method,
      params: {
        ...params,
        _meta: {
          [PROTOCOL_VERSION_KEY]: MODERN_VERSION,
          [CLIENT_CAPABILITIES_KEY]: {},
        },
      },
    },
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': MODERN_VERSION,
      'mcp-method': method,
      ...(method === 'tools/call' ? { 'mcp-name': params.name } : {}),
    },
  };
}

/** Keeps the log reviewable: large tool catalogs print as names, long bodies truncate. */
function compactMessage(message) {
  if (message?.result === undefined || !Array.isArray(message.result.tools)) return message;
  return {
    ...message,
    result: { ...message.result, tools: message.result.tools.map((tool) => tool.name) },
  };
}

function preview(text, limit = 700) {
  return text.length > limit ? `${text.slice(0, limit)}... (${text.length} chars)` : text;
}

function parseReply(text, contentType) {
  const trimmed = text.trim();
  const isSse =
    (contentType ?? '').includes('text/event-stream') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('event:');
  if (isSse) {
    const messages = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice('data:'.length).trim();
      if (payload !== '') messages.push(JSON.parse(payload));
    }
    return { shape: 'sse', messages };
  }
  return { shape: 'json', messages: [JSON.parse(trimmed)] };
}

async function post(label, request) {
  log(`\n=== ${label}`);
  log(`POST ${endpoint}`);
  printJson('headers:', request.headers);
  printJson('body:', request.body);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify(request.body),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  const rawText = await response.text();
  const reply = parseReply(rawText, response.headers.get('content-type'));
  const message = reply.messages.find((entry) => entry.id === request.body.id) ?? reply.messages[0];

  log(`<- HTTP ${response.status} (${reply.shape})`);
  printJson('raw:', preview(rawText.trim()));
  printJson('message:', compactMessage(message));
  return { status: response.status, shape: reply.shape, rawText, message };
}

/** Sleep that returns early when the wait is cancelled. */
function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

async function waitForHealth(timeoutMs, signal) {
  const deadline = Date.now() + timeoutMs;
  let attempts = 0;
  while (!signal.aborted && Date.now() < deadline) {
    attempts += 1;
    try {
      const response = await fetch(healthUrl, {
        // Clamp to the remaining wait so one stalled probe cannot overrun it.
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(Math.max(1, Math.min(HEALTH_TIMEOUT_MS, deadline - Date.now()))),
        ]),
      });
      const body = (await response.text()).trim();
      if (response.status === 200 && body === 'ok') return attempts;
    } catch {
      // Not listening yet, this attempt timed out, or the wait was cancelled.
    }
    await sleep(250, signal);
  }
  throw new Error(
    signal.aborted
      ? 'gateway health wait cancelled'
      : `gateway health check at ${healthUrl} never answered ok`
  );
}

/**
 * Health wait that gives up the moment the gateway process exits (port
 * collision, npx failure) instead of blocking for the whole wait window. The
 * exit also cancels the health loop, so an abandoned loop cannot keep the
 * process alive after the failure.
 */
function waitForHealthy(gateway, timeoutMs) {
  const controller = new AbortController();
  let onExit;
  const exited = new Promise((_, reject) => {
    onExit = (code, signal) => {
      reject(
        new Error(
          `gateway exited before answering health (code ${code ?? 'null'}, signal ${signal ?? 'none'})`
        )
      );
      controller.abort();
    };
    gateway.once('exit', onExit);
  });
  const healthy = waitForHealth(timeoutMs, controller.signal).catch((error) => {
    throw controller.signal.aborted
      ? new Error('gateway health wait cancelled by an early gateway exit')
      : error;
  });
  return Promise.race([healthy, exited]).finally(() => gateway.off('exit', onExit));
}

/** Never probe a gateway this script did not spawn: an occupied port is a hard stop. */
async function ensurePortFree() {
  let response;
  try {
    response = await fetch(healthUrl, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(
        `${healthUrl} did not answer within ${HEALTH_TIMEOUT_MS}ms: cannot prove the port is free; ` +
          'set CHAIN_PORT to a free port and re-run'
      );
    }
    return; // Connection refused: nothing is listening.
  }
  let body = '';
  try {
    body = (await response.text()).trim();
  } catch {
    // Occupied regardless of whether the body arrived.
  }
  throw new Error(
    `something already answers ${healthUrl} (HTTP ${response.status}${body === '' ? '' : `: ${preview(body.replace(/\s+/g, ' '), 160)}`}); ` +
      'set CHAIN_PORT to a free port and re-run, this script only probes a gateway it spawned'
  );
}

async function stopGateway(gateway) {
  if (gateway === null || gateway.exitCode !== null || gateway.signalCode !== null) return;
  const exited = new Promise((resolve) => gateway.once('exit', resolve));
  try {
    process.kill(-gateway.pid, 'SIGTERM');
  } catch {
    gateway.kill('SIGTERM');
  }
  const timer = setTimeout(() => {
    try {
      process.kill(-gateway.pid, 'SIGKILL');
    } catch {
      gateway.kill('SIGKILL');
    }
  }, 5_000);
  let graceTimer;
  await Promise.race([
    exited,
    new Promise((resolve) => {
      graceTimer = setTimeout(resolve, 6_000);
    }),
  ]);
  clearTimeout(timer);
  clearTimeout(graceTimer);
}

let gateway = null;

/** An interrupted run must not orphan the detached gateway (and its child). */
async function shutdown(signal) {
  log(`\nReceived ${signal}: stopping the gateway.`);
  await stopGateway(gateway);
  process.exit(1);
}
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

if (!existsSync(distEntry)) {
  log(`Missing ${distEntry}: run pnpm --filter @veritas-kanban/mcp build first.`);
  process.exit(1);
}

try {
  await ensurePortFree();
} catch (error) {
  log(`\nERROR ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const gatewayArgs = [
  '-y',
  'supergateway@4.2.1',
  '--stdio',
  `node ${distEntry}`,
  '--outputTransport',
  'streamableHttp',
  '--port',
  port,
  '--streamableHttpPath',
  '/local/mcp',
  '--healthEndpoint',
  '/healthz',
];

log(`Gateway: npx ${gatewayArgs.join(' ')}`);
log(`VK API: ${process.env.VK_API_URL ?? 'http://localhost:3001 (default)'}`);
if (port !== '8112') log(`Note: CHAIN_PORT=${port}`);

gateway = spawn('npx', gatewayArgs, {
  cwd: repoRoot,
  env: process.env,
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
gateway.stdout.setEncoding('utf8');
gateway.stdout.on('data', (chunk) => process.stderr.write(`[gateway] ${chunk}`));
gateway.stderr.setEncoding('utf8');
gateway.stderr.on('data', (chunk) => process.stderr.write(`[gateway] ${chunk}`));

try {
  const attempts = await waitForHealthy(gateway, HEALTH_WAIT_MS);
  log(`Gateway healthy after ${attempts} health probe(s).`);

  // 1. Modern opening.
  const discover = await post('server/discover (modern opening)', modernRequest('server/discover'));
  check('discover HTTP 200', discover.status === 200, discover.status);
  const discoverResult = discover.message?.result;
  check(
    'discover advertises 2026-07-28',
    Array.isArray(discoverResult?.supportedVersions) &&
      discoverResult.supportedVersions.includes(MODERN_VERSION),
    discoverResult?.supportedVersions
  );
  check(
    'discover resultType is complete',
    discoverResult?.resultType === 'complete',
    discoverResult?.resultType
  );
  if (discoverResult) {
    printJson('DiscoverResult:', discoverResult);
  }

  // 2. Tool catalog with cache hints.
  const list = await post('tools/list (modern, cache hints)', modernRequest('tools/list'));
  const listResult = list.message?.result;
  const tools = listResult?.tools;
  check('tools/list returns tools', Array.isArray(tools) && tools.length > 0, tools?.length);
  check('tools/list carries ttlMs', typeof listResult?.ttlMs === 'number', listResult?.ttlMs);
  check(
    'tools/list carries cacheScope',
    typeof listResult?.cacheScope === 'string',
    listResult?.cacheScope
  );
  log(
    `Tools: ${Array.isArray(tools) ? tools.length : 0}; hints: ttlMs=${listResult?.ttlMs} cacheScope=${listResult?.cacheScope}`
  );

  // 3. A real tool call against VK data.
  const call = await post(
    'tools/call list_tasks (real VK data)',
    modernRequest('tools/call', { name: 'list_tasks', arguments: {} })
  );
  const callResult = call.message?.result;
  check(
    'tools/call resultType is complete in the raw body',
    call.rawText.includes('"resultType":"complete"')
  );
  check('tools/call result is not an error', callResult?.isError !== true, callResult);
  let tasks = null;
  try {
    tasks = JSON.parse(callResult?.content?.[0]?.text ?? '');
  } catch {
    tasks = null;
  }
  check(
    'tools/call returns the live task list',
    Array.isArray(tasks) && tasks.length > 0,
    Array.isArray(tasks) ? tasks.length : callResult?.content?.[0]?.text
  );
  if (Array.isArray(tasks) && tasks.length > 0) {
    log(`Tasks: ${tasks.length}; first: ${tasks[0].id} ${JSON.stringify(tasks[0].title)}`);
  }

  // 4. Legacy opening: modern-only posture rejects it with -32022.
  const legacyRequest = {
    body: {
      jsonrpc: '2.0',
      id: nextId++,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'legacy-probe', version: '0.0.0' },
      },
    },
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
      'mcp-method': 'initialize',
    },
  };
  const legacy = await post('initialize 2025-11-25 (posture check)', legacyRequest);
  check(
    'legacy initialize is rejected with -32022',
    legacy.message?.error?.code === -32022,
    legacy.message?.error
  );
  check(
    'rejection names 2026-07-28 as supported',
    Array.isArray(legacy.message?.error?.data?.supported) &&
      legacy.message.error.data.supported.includes(MODERN_VERSION),
    legacy.message?.error?.data
  );
  log(
    `Legacy rejection shape: HTTP ${legacy.status} (${legacy.shape}), code ${legacy.message?.error?.code}`
  );

  // 5. Gateway health endpoint.
  log(`\n=== GET ${healthUrl}`);
  const health = await fetch(healthUrl, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
  const healthBody = (await health.text()).trim();
  log(`<- HTTP ${health.status}: ${healthBody}`);
  check('health endpoint answers ok', health.status === 200 && healthBody === 'ok', {
    status: health.status,
    body: healthBody,
  });
} catch (error) {
  failures.push(`probe run threw: ${error instanceof Error ? error.message : String(error)}`);
  log(`\nERROR ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await stopGateway(gateway);
  log('');
  if (failures.length === 0) {
    log('CHAIN OK: every probe passed.');
  } else {
    log(`CHAIN FAILED: ${failures.length} failing probe(s): ${failures.join('; ')}`);
    process.exitCode = 1;
  }
}
