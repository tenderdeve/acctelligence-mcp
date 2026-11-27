import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { createPool, type Db } from '../src/db/pool.js';
import { createLogger } from '../src/logger.js';

export const TEST_USER = { email: 'tester@acctelligence.dev', password: 'correct-horse-battery-1' } as const;
export const TEST_REDIRECT_URI = 'http://127.0.0.1:8976/callback';

const ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));

/** Reads the host, port and database name from a postgres URL. */
function databaseIdentity(url: string): { host: string; port: string; name: string } {
  const parsed = new URL(url);
  return {
    host: parsed.hostname || 'localhost',
    port: parsed.port || '5432',
    name: decodeURIComponent(parsed.pathname.slice(1)),
  };
}

/** Test database URL, which must never be the main database because tests wipe it. */
export function testDatabaseUrl(): string {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL must be set (in the environment or .env) to run the test suite');

  const test = databaseIdentity(url);
  if (!/test/i.test(test.name)) {
    throw new Error(
      `Refusing to use TEST_DATABASE_URL database "${test.name}": its schema is dropped, so its name must contain "test"`,
    );
  }
  const devUrl = process.env.DATABASE_URL;
  if (devUrl) {
    const dev = databaseIdentity(devUrl);
    if (dev.host === test.host && dev.port === test.port && dev.name === test.name) {
      throw new Error(
        `TEST_DATABASE_URL and DATABASE_URL both point at ${test.host}:${test.port}/${test.name}; use a separate test database`,
      );
    }
  }
  return url;
}

/** Test config with rate limits of 10,000 so tests only hit them on purpose. */
export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    HOST: '127.0.0.1',
    PORT: '0',
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MCP_PER_MINUTE: '10000',
    RATE_LIMIT_OAUTH_PER_MINUTE: '10000',
    RATE_LIMIT_LOGIN_PER_15_MINUTES: '10000',
    RATE_LIMIT_DOWNLOADS_PER_MINUTE: '10000',
    ...overrides,
  });
}

export interface TestServer {
  baseUrl: string;
  config: Config;
  db: Db;
  close(): Promise<void>;
}

/** Starts the real app on a free local port so its URLs match the real address. */
export async function startTestServer(overrides: Record<string, string> = {}): Promise<TestServer> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const config = testConfig({ PUBLIC_URL: baseUrl, ...overrides });
  const db = createPool(config.databaseUrl);
  const app = createApp({ config, db, logger: createLogger('silent') });
  server.on('request', app.app);

  return {
    baseUrl,
    config,
    db,
    async close() {
      await app.close();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        }),
      );
      await db.end();
    },
  };
}

export type AuthMethod = 'none' | 'client_secret_basic' | 'client_secret_post';

export interface RegisteredClient {
  clientId: string;
  clientSecret?: string;
  authMethod: AuthMethod;
  redirectUri: string;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
  client: RegisteredClient;
}

async function expectStatus(res: Response, status: number, step: string): Promise<void> {
  if (res.status !== status)
    throw new Error(`${step}: expected HTTP ${status}, got ${res.status}: ${await res.text()}`);
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export async function registerClient(baseUrl: string, authMethod: AuthMethod = 'none'): Promise<RegisteredClient> {
  const res = await fetch(`${baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Integration test client',
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: authMethod,
    }),
  });
  await expectStatus(res, 201, 'register');
  const body = (await res.json()) as { client_id: string; client_secret?: string };
  return { clientId: body.client_id, clientSecret: body.client_secret, authMethod, redirectUri: TEST_REDIRECT_URI };
}

/** Adds the client's credentials (client_id and secret) to a token request. */
export function withClientAuth(client: RegisteredClient, form: URLSearchParams): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (client.authMethod === 'client_secret_basic') {
    const credentials = `${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret ?? '')}`;
    headers.Authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
  } else {
    form.set('client_id', client.clientId);
    if (client.authMethod === 'client_secret_post') form.set('client_secret', client.clientSecret ?? '');
  }
  return headers;
}

/** Runs the full OAuth sign-in over HTTP the same way an MCP client does. */
export async function obtainTokens(
  baseUrl: string,
  {
    scope,
    authMethod = 'none',
    user = TEST_USER,
  }: { scope?: string; authMethod?: AuthMethod; user?: { email: string; password: string } } = {},
): Promise<TokenSet> {
  const client = await registerClient(baseUrl, authMethod);
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(16).toString('base64url');
  const resource = `${baseUrl}/mcp`;

  const authorizeUrl = new URL('/authorize', baseUrl);
  authorizeUrl.search = new URLSearchParams({
    response_type: 'code',
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    resource,
    ...(scope !== undefined && { scope }),
  }).toString();
  const consent = await fetch(authorizeUrl);
  await expectStatus(consent, 200, 'authorize');
  const html = await consent.text();
  const requestInput = /<input[^>]*name="request_id"[^>]*>/.exec(html)?.[0];
  const requestId = requestInput && /value="([^"]+)"/.exec(requestInput)?.[1];
  if (!requestId) throw new Error('authorize: consent page has no request_id field');

  const approval = await fetch(`${baseUrl}/authorize`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: baseUrl },
    body: new URLSearchParams({
      request_id: requestId,
      email: user.email,
      password: user.password,
      decision: 'approve',
    }),
  });
  await expectStatus(approval, 303, 'approve');
  const location = new URL(approval.headers.get('location') ?? '');
  if (location.searchParams.get('state') !== state) throw new Error('approve: state was not echoed back');
  if (location.searchParams.get('iss') !== baseUrl) throw new Error('approve: iss does not match the issuer');
  const code = location.searchParams.get('code');
  if (!code) throw new Error(`approve: no code in redirect ${location.href}`);

  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: client.redirectUri,
    code_verifier: verifier,
    resource,
  });
  const headers = withClientAuth(client, form);
  const tokenRes = await fetch(`${baseUrl}/token`, { method: 'POST', headers, body: form });
  await expectStatus(tokenRes, 200, 'token');
  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    scope: string;
  };
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresIn: tokens.expires_in,
    scope: tokens.scope,
    client,
  };
}
