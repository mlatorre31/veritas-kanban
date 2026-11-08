/**
 * MCP protocol negotiation: wire-level tests.
 *
 * Spawns the built server (`mcp/dist/index.js`) as a child process and speaks
 * newline-delimited JSON-RPC over its stdio. The other suites call handlers
 * directly; only this suite sees era negotiation, the per-request envelope,
 * result stamping, and the legacy rejection the serving entry owns.
 *
 * Posture: `serveStdio(..., { legacy: 'reject' })` (modern-only), per the
 * Task 001/002 verdict, so the `legacy: 'serve'` branch of the posture rule
 * does not apply here.
 *
 * Like the other live suites, the resource-read scenario needs the VK server at
 * `localhost:3001` (the VK-independence scenario uses its own closed-port
 * `VK_API_URL` and needs nothing).
 */
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

const MODERN_VERSION = '2026-07-28';
const PROTOCOL_VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const CLIENT_CAPABILITIES_KEY = 'io.modelcontextprotocol/clientCapabilities';

/** `mcp/`: this file lives in `mcp/src/__tests__/`. */
const mcpRoot = fileURLToPath(new URL('../..', import.meta.url));
const distEntry = join(mcpRoot, 'dist', 'index.js');

/** The per-request envelope every 2026-07-28 request carries. */
function modernParams(params: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...params,
    _meta: {
      [PROTOCOL_VERSION_KEY]: MODERN_VERSION,
      [CLIENT_CAPABILITIES_KEY]: {},
    },
  };
}

interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

interface RpcResponse {
  jsonrpc: '2.0';
  id: number;
  result?: Record<string, unknown> & { resultType?: string };
  error?: RpcError;
}

interface PendingRequest {
  resolve: (message: RpcResponse) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Minimal newline-delimited JSON-RPC client over a spawned server's stdio. */
class StdioServer {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRequest>();
  private buffer = '';
  private nextId = 1;
  /** Stderr output, surfaced in assertion failures (the server logs rejections there). */
  readonly stderr: string[] = [];

  constructor(env: Record<string, string> = {}) {
    this.child = spawn(process.execPath, [distEntry], {
      cwd: mcpRoot,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.onData(chunk));
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk: string) => this.stderr.push(chunk));
    this.child.on('exit', () => this.failPending(new Error('server exited')));
  }

  /** Reject every in-flight request, so a broken transport surfaces its cause. */
  private failPending(error: Error): void {
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let index: number;
    while ((index = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (line === '') continue;
      let message: RpcResponse;
      try {
        message = JSON.parse(line) as RpcResponse;
      } catch {
        // A non-JSON line means something else wrote to the server's stdout.
        // Without this the handler would throw unattributed and every waiter
        // would sit until its own timeout with no cause.
        this.buffer = '';
        this.failPending(
          new Error(
            `stdout contamination: expected one JSON-RPC message per line, got: ${line.slice(0, 120)}${line.length > 120 ? '...' : ''}`
          )
        );
        return;
      }
      const settle = this.pending.get(message.id);
      if (settle) {
        this.pending.delete(message.id);
        clearTimeout(settle.timer);
        settle.resolve(message);
      }
    }
  }

  request(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 10_000
  ): Promise<RpcResponse> {
    const id = this.nextId++;
    const frame = { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(
            `No response to ${method} within ${timeoutMs}ms. stderr: ${this.stderr.join('').trim()}`
          )
        );
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify(frame)}\n`);
    });
  }

  async close(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const exited = new Promise<void>((resolve) => this.child.once('exit', () => resolve()));
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill('SIGKILL'), 3_000);
    await exited;
    clearTimeout(timer);
  }
}

beforeAll(() => {
  // The suite must test the current source, not a stale (or absent) build:
  // `dist/` is gitignored and the acceptance command runs vitest alone.
  const tscBin = fileURLToPath(import.meta.resolve('typescript/bin/tsc'));
  try {
    execFileSync(process.execPath, [tscBin], { cwd: mcpRoot, stdio: 'pipe' });
  } catch (error) {
    // A bare "Command failed" hides tsc's diagnostics, which go to stdout.
    const failure = error as { stdout?: unknown; stderr?: unknown };
    throw new Error(
      `tsc build failed in ${mcpRoot}:\n${String(failure.stdout ?? '')}${String(failure.stderr ?? '')}`
    );
  }
  expect(existsSync(distEntry)).toBe(true);
}, 120_000);

describe('protocol negotiation over stdio', () => {
  const started: StdioServer[] = [];

  function start(env: Record<string, string> = {}): StdioServer {
    const instance = new StdioServer(env);
    started.push(instance);
    return instance;
  }

  afterEach(async () => {
    await Promise.all(started.splice(0).map((instance) => instance.close()));
  });

  it('answers a modern server/discover opening with the supported revision', async () => {
    const server = start();
    const response = await server.request('server/discover', modernParams());

    expect(response.error).toBeUndefined();
    // DiscoverResult: { supportedVersions, capabilities, resultType, ttlMs, cacheScope, _meta }
    expect(response.result?.supportedVersions).toContain(MODERN_VERSION);
    expect(response.result?.capabilities).toEqual({ tools: {}, resources: {} });
    expect(response.result?.resultType).toBe('complete');
    expect(response.result?.ttlMs).toBe(0);
    expect(response.result?.cacheScope).toBe('private');
    expect(response.result?._meta).toMatchObject({
      'io.modelcontextprotocol/serverInfo': { name: 'veritas-kanban' },
    });
  });

  it('rejects a legacy initialize with -32022 and stays open for a modern opening', async () => {
    const server = start();
    const legacy = await server.request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'legacy-probe', version: '0.0.0' },
    });

    expect(legacy.result).toBeUndefined();
    expect(legacy.error?.code).toBe(-32022);
    expect(legacy.error?.data).toMatchObject({
      supported: [MODERN_VERSION],
      requested: '2025-11-25',
    });

    // Hermes' `auto` negotiation relies on this: the rejection must not close
    // the connection, so the modern fallback can follow on the same transport.
    const discover = await server.request('server/discover', modernParams());
    expect(discover.error).toBeUndefined();
    expect(discover.result?.supportedVersions).toContain(MODERN_VERSION);
  });

  it('serves tools/list with cache hints in the modern era', async () => {
    const server = start();
    await server.request('server/discover', modernParams());
    const response = await server.request('tools/list', modernParams());

    expect(response.error).toBeUndefined();
    const tools = response.result?.tools as unknown[];
    expect(Array.isArray(tools)).toBe(true);
    expect(tools.length).toBeGreaterThan(0);
    expect(response.result?.ttlMs).toBe(0);
    expect(response.result?.cacheScope).toBe('private');
  });

  it('rejects an unknown tool name with -32602', async () => {
    const server = start();
    await server.request('server/discover', modernParams());
    const response = await server.request(
      'tools/call',
      modernParams({ name: 'no_such_tool', arguments: {} })
    );

    expect(response.result).toBeUndefined();
    expect(response.error?.code).toBe(-32602);
  });

  it('rejects a read of a missing task resource with -32602', async () => {
    const server = start();
    await server.request('server/discover', modernParams());
    const response = await server.request(
      'resources/read',
      modernParams({ uri: 'kanban://task/does-not-exist' })
    );

    expect(response.result).toBeUndefined();
    expect(response.error?.code).toBe(-32602);
  });

  it('stamps resultType complete on a successful tools/call', async () => {
    const server = start();
    await server.request('server/discover', modernParams());
    const response = await server.request(
      'tools/call',
      modernParams({ name: 'list_tasks', arguments: {} }),
      40_000
    );

    expect(response.error).toBeUndefined();
    expect(response.result?.isError ?? false).toBe(false);
    // Every handler return path must be result-compliant (requirements M9).
    expect(response.result?.resultType).toBe('complete');
  }, 45_000);

  it('negotiates and lists tools without the VK API, and fails a call fast', async () => {
    // Port 1 has no listener: every VK API call is refused immediately.
    const server = start({ VK_API_URL: 'http://127.0.0.1:1' });

    const discover = await server.request('server/discover', modernParams());
    expect(discover.result?.supportedVersions).toContain(MODERN_VERSION);

    const list = await server.request('tools/list', modernParams());
    expect((list.result?.tools as unknown[]).length).toBeGreaterThan(0);

    const startedAt = Date.now();
    const call = await server.request(
      'tools/call',
      modernParams({ name: 'list_tasks', arguments: {} }),
      40_000
    );
    const elapsedMs = Date.now() - startedAt;

    // A refused connection bounds the call immediately; the 30s API timeout is
    // not what this scenario exercises. The black-hole case below pins the
    // timeout path.
    expect(call.error).toBeUndefined();
    expect(call.result?.isError).toBe(true);
    // The error return path is result-compliant too (requirements M9).
    expect(call.result?.resultType).toBe('complete');
    expect(elapsedMs).toBeLessThan(31_000);
  }, 45_000);

  it('maps a hung VK API resource read to -32603', async () => {
    // A listener that accepts connections and never answers. The closed-port
    // seam above cannot see this class: connection refusal fails at once,
    // while a hung request only ends through the API timeout.
    const sockets = new Set<net.Socket>();
    const blackHole = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise<void>((resolve) => blackHole.listen(0, '127.0.0.1', resolve));
    const { port } = blackHole.address() as net.AddressInfo;

    try {
      const server = start({
        VK_API_URL: `http://127.0.0.1:${port}`,
        VK_API_TIMEOUT_MS: '2000',
      });
      await server.request('server/discover', modernParams());

      const startedAt = Date.now();
      const response = await server.request(
        'resources/read',
        modernParams({ uri: 'kanban://task/hung' }),
        8_000
      );
      const elapsedMs = Date.now() - startedAt;

      // Any non-protocol error on a resource path must surface as the JSON-RPC
      // internal error, not the DOMException timeout code 23.
      expect(response.error?.code).toBe(-32603);
      expect(response.error?.code).not.toBe(23);
      expect(response.error?.message).toMatch(/timeout/i);
      // The 2s API timeout, not the request bound, ends the call.
      expect(elapsedMs).toBeLessThan(8_000);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => blackHole.close(() => resolve()));
    }
  });

  it('characterizes a tools/list without _meta', async () => {
    const server = start();

    // Claim-less opening on a fresh connection: classified 2025-era, so the
    // modern-only entry rejects it with unsupported-protocol-version.
    const opening = await server.request('tools/list');
    expect(opening.result).toBeUndefined();
    expect(opening.error?.code).toBe(-32022);
    expect(opening.error?.data).toMatchObject({ supported: [MODERN_VERSION] });

    // The discover answer alone leaves the connection on its probe instance, so a
    // claim-less frame is still classified as a 2025-era opening here.
    await server.request('server/discover', modernParams());
    const afterProbe = await server.request('tools/list');
    expect(afterProbe.error?.code).toBe(-32022);

    // A second modern request pins the connection; from then on a claim-less
    // frame is Invalid Params from the per-request envelope check.
    await server.request('tools/list', modernParams());
    const pinned = await server.request('tools/list');
    expect(pinned.result).toBeUndefined();
    expect(pinned.error?.code).toBe(-32602);
  });
});
