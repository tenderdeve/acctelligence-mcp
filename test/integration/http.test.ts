import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/oauth/crypto.js';
import { obtainTokens, startTestServer, type TestServer } from '../helpers.js';

let server: TestServer;
let accessToken: string;

beforeAll(async () => {
  server = await startTestServer();
  ({ accessToken } = await obtainTokens(server.baseUrl));
});
afterAll(() => server.close());

const mcpHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
});

const listTools = (baseUrl: string, token: string) =>
  fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: mcpHeaders(token),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });

/** Uses node:http because fetch cannot change the Host header. */
function getWithHost(baseUrl: string, path: string, host: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(new URL(path, baseUrl), { headers: { Host: host } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

describe('health check, 404 and method routes', () => {
  it('GET /healthz reports ok', async () => {
    const res = await fetch(`${server.baseUrl}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('unknown routes answer 404 JSON', async () => {
    const res = await fetch(`${server.baseUrl}/nope`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });

  it('sets X-Content-Type-Options and X-Request-Id, and hides X-Powered-By', async () => {
    for (const path of ['/healthz', '/nope']) {
      const res = await fetch(`${server.baseUrl}${path}`);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-request-id')).toBeTruthy();
      expect(res.headers.get('x-powered-by')).toBeNull();
    }
  });
});

describe('Host header validation', () => {
  it('rejects a host that is not allowed', async () => {
    const res = await getWithHost(server.baseUrl, '/healthz', 'evil.example');
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body)).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 }, id: null });
  });

  it('accepts localhost', async () => {
    const port = new URL(server.baseUrl).port;
    expect((await getWithHost(server.baseUrl, '/healthz', `localhost:${port}`)).status).toBe(200);
  });
});

describe('/mcp', () => {
  it('answers malformed JSON with a JSON-RPC parse error', async () => {
    const res = await fetch(`${server.baseUrl}/mcp`, {
      method: 'POST',
      headers: mcpHeaders(accessToken),
      body: '{"jsonrpc": "2.0", "id": 1,',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null });
  });

  it.each(['GET', 'DELETE'])('answers %s with 405 (stateless serving)', async (method) => {
    const res = await fetch(`${server.baseUrl}/mcp`, {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json, text/event-stream' },
    });
    expect(res.status).toBe(405);
  });
});

describe('CORS', () => {
  const preflight = (path: string, requestHeaders: string) =>
    fetch(`${server.baseUrl}${path}`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://client.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': requestHeaders,
      },
    });

  const list = (value: string | null) => (value ?? '').split(',').map((v) => v.trim().toLowerCase());

  it('answers the /mcp preflight', async () => {
    const res = await preflight('/mcp', 'authorization, content-type, mcp-protocol-version');
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    expect(list(res.headers.get('access-control-allow-methods'))).toEqual(
      expect.arrayContaining(['get', 'post', 'delete', 'options']),
    );
    expect(list(res.headers.get('access-control-allow-headers'))).toEqual(
      expect.arrayContaining([
        'authorization',
        'content-type',
        'accept',
        'mcp-protocol-version',
        'mcp-session-id',
        'last-event-id',
      ]),
    );
    expect(list(res.headers.get('access-control-expose-headers'))).toEqual(
      expect.arrayContaining(['www-authenticate', 'mcp-session-id', 'mcp-protocol-version', 'retry-after']),
    );
  });

  it('answers the /token preflight', async () => {
    const res = await preflight('/token', 'authorization, content-type');
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    expect(list(res.headers.get('access-control-allow-methods'))).toEqual(expect.arrayContaining(['post']));
    expect(list(res.headers.get('access-control-allow-headers'))).toEqual(
      expect.arrayContaining(['authorization', 'content-type']),
    );
    expect(list(res.headers.get('access-control-expose-headers'))).toContain('www-authenticate');
  });

  it('exposes WWW-Authenticate on the 401 from /mcp', async () => {
    const res = await fetch(`${server.baseUrl}/mcp`, {
      method: 'POST',
      headers: { Origin: 'https://client.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('www-authenticate')).toMatch(/^Bearer /);
  });
});

describe('rate limiting', () => {
  let limited: TestServer;
  let token: string;
  let otherToken: string;
  const otherUser = {
    email: `ratelimit-${randomBytes(6).toString('hex')}@acctelligence.dev`,
    password: 'rate-limit-test-password',
  };

  beforeAll(async () => {
    limited = await startTestServer({ RATE_LIMIT_MCP_PER_MINUTE: '2', RATE_LIMIT_LOGIN_PER_15_MINUTES: '3' });
    await limited.db.query(
      `INSERT INTO users (email, display_name, password_hash) VALUES ($1, 'Rate Limit Test', $2)`,
      [otherUser.email, await hashPassword(otherUser.password)],
    );
    // This uses two of the three sign-in attempts.
    ({ accessToken: token } = await obtainTokens(limited.baseUrl));
    ({ accessToken: otherToken } = await obtainTokens(limited.baseUrl, { user: otherUser }));
  });
  afterAll(async () => {
    await limited.db.query('DELETE FROM users WHERE email = $1', [otherUser.email]);
    await limited.close();
  });

  it('limits /mcp per user with a JSON-RPC body and draft-8 headers', async () => {
    const first = await listTools(limited.baseUrl, token);
    expect(first.status).toBe(200);
    expect(first.headers.get('ratelimit')).toMatch(/r=1; t=\d+/);
    expect(first.headers.get('ratelimit-policy')).toMatch(/q=2; w=60/);
    expect((await listTools(limited.baseUrl, token)).status).toBe(200);

    const res = await listTools(limited.baseUrl, token);
    expect(res.status).toBe(429);
    expect(res.headers.get('ratelimit')).toMatch(/r=0; t=\d+/);
    expect(res.headers.get('ratelimit-policy')).toMatch(/q=2; w=60/);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(res.headers.get('x-ratelimit-limit')).toBeNull();
    const body = (await res.json()) as { error: { message: string } };
    expect(body).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 }, id: null });
    expect(body.error.message).toMatch(/^Rate limit exceeded\. Retry after \d+ seconds\.$/);

    // The limit is per user, so another user on the same IP still gets through.
    expect((await listTools(limited.baseUrl, otherToken)).status).toBe(200);
  });

  it('limits sign-in attempts on POST /authorize', async () => {
    const attempt = () =>
      fetch(`${limited.baseUrl}/authorize`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: limited.baseUrl },
        body: new URLSearchParams({ request_id: 'unknown', email: 'a@b.example', password: 'x', decision: 'approve' }),
      });
    expect((await attempt()).status).toBe(400);

    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.headers.get('ratelimit-policy')).toMatch(/q=3; w=900/);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    // The sign-in page is a browser page, so the limit error is HTML.
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect((await res.text()).trimStart()).toMatch(/^</);
  });
});
