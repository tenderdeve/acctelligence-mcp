import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256 } from '../../src/oauth/crypto.js';
import { SCOPES } from '../../src/oauth/scopes.js';
import { purgeExpired } from '../../src/services/cleanup.js';
import {
  obtainTokens,
  pkcePair,
  registerClient,
  startTestServer,
  TEST_REDIRECT_URI,
  TEST_USER,
  withClientAuth,
  type AuthMethod,
  type RegisteredClient,
  type TestServer,
} from '../helpers.js';

let server: TestServer;
let baseUrl: string;
let resource: string;

beforeAll(async () => {
  server = await startTestServer();
  baseUrl = server.baseUrl;
  resource = `${baseUrl}/mcp`;
});
afterAll(() => server.close());

// Helpers

async function register(body: unknown, contentType = 'application/json'): Promise<Response> {
  return fetch(`${baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function registerWith(redirectUris: string[], extra: Record<string, unknown> = {}): Promise<RegisteredClient> {
  const res = await register({ client_name: 'OAuth test client', redirect_uris: redirectUris, ...extra });
  expect(res.status).toBe(201);
  const body = (await res.json()) as {
    client_id: string;
    client_secret?: string;
    token_endpoint_auth_method: AuthMethod;
  };
  return {
    clientId: body.client_id,
    clientSecret: body.client_secret,
    authMethod: body.token_endpoint_auth_method,
    redirectUri: redirectUris[0] ?? '',
  };
}

interface AuthorizeOptions {
  redirectUri?: string;
  params?: Record<string, string | undefined>;
}

function authorizeUrl(client: RegisteredClient, challenge: string, state: string, opts: AuthorizeOptions = {}): URL {
  const url = new URL('/authorize', baseUrl);
  const params: Record<string, string | undefined> = {
    response_type: 'code',
    client_id: client.clientId,
    redirect_uri: opts.redirectUri ?? client.redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    resource,
    ...opts.params,
  };
  for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, value);
  return url;
}

const getAuthorize = (url: URL | string) => fetch(url, { redirect: 'manual' });

function requestIdFrom(html: string): string {
  const input = /<input[^>]*name="request_id"[^>]*>/.exec(html)?.[0];
  const id = input && /value="([^"]+)"/.exec(input)?.[1];
  if (!id) throw new Error('consent page has no request_id');
  return id;
}

async function startAuthorization(client: RegisteredClient, opts: AuthorizeOptions & { scope?: string } = {}) {
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(8).toString('base64url');
  const res = await getAuthorize(
    authorizeUrl(client, challenge, state, { ...opts, params: { scope: opts.scope, ...opts.params } }),
  );
  expect(res.status).toBe(200);
  return { requestId: requestIdFrom(await res.text()), verifier, state };
}

function submitConsent(fields: Record<string, string>, origin = baseUrl): Promise<Response> {
  return fetch(`${baseUrl}/authorize`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: origin },
    body: new URLSearchParams(fields),
  });
}

const approve = (requestId: string, overrides: Record<string, string> = {}) =>
  submitConsent({
    request_id: requestId,
    email: TEST_USER.email,
    password: TEST_USER.password,
    decision: 'approve',
    ...overrides,
  });

async function authorizeCode(client: RegisteredClient, opts: AuthorizeOptions & { scope?: string } = {}) {
  const { requestId, verifier, state } = await startAuthorization(client, opts);
  const res = await approve(requestId);
  expect(res.status).toBe(303);
  const code = new URL(res.headers.get('location') ?? '').searchParams.get('code');
  if (!code) throw new Error('no code in redirect');
  return { code, verifier, state, redirectUri: opts.redirectUri ?? client.redirectUri };
}

function tokenRequest(
  client: RegisteredClient,
  params: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  const form = new URLSearchParams(params);
  return fetch(`${baseUrl}/token`, {
    method: 'POST',
    headers: { ...withClientAuth(client, form), ...headers },
    body: form,
  });
}

const exchangeCode = (
  client: RegisteredClient,
  grant: { code: string; verifier: string; redirectUri: string },
  overrides: Record<string, string> = {},
) =>
  tokenRequest(client, {
    grant_type: 'authorization_code',
    code: grant.code,
    redirect_uri: grant.redirectUri,
    code_verifier: grant.verifier,
    resource,
    ...overrides,
  });

const refresh = (client: RegisteredClient, refreshToken: string, extra: Record<string, string> = {}) =>
  tokenRequest(client, { grant_type: 'refresh_token', refresh_token: refreshToken, ...extra });

interface TokenBody {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  scope: string;
}

async function tokensFrom(res: Response): Promise<TokenBody> {
  expect(res.status).toBe(200);
  return (await res.json()) as TokenBody;
}

async function expectOAuthError(res: Response, status: number, error: string): Promise<void> {
  expect(res.status).toBe(status);
  const body = (await res.json()) as { error: string; error_description?: string };
  expect(body.error).toBe(error);
  expect(typeof body.error_description).toBe('string');
}

function listTools(token: string): Promise<Response> {
  return fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
}

async function toolNames(res: Response): Promise<string[]> {
  expect(res.status).toBe(200);
  const text = await res.text();
  const json = res.headers.get('content-type')?.includes('text/event-stream')
    ? (/^data: (.+)$/m.exec(text)?.[1] ?? '')
    : text;
  const message = JSON.parse(json) as { result: { tools: { name: string }[] } };
  return message.result.tools.map((tool) => tool.name).sort();
}

async function expectMcpUnauthorized(token: string): Promise<void> {
  const res = await listTools(token);
  expect(res.status).toBe(401);
  expect(res.headers.get('www-authenticate')).toContain('resource_metadata=');
}

function expectErrorRedirect(res: Response, error: string, state: string): URL {
  expect([302, 303]).toContain(res.status);
  const location = new URL(res.headers.get('location') ?? '');
  expect(location.origin + location.pathname).toBe(TEST_REDIRECT_URI);
  expect(location.searchParams.get('error')).toBe(error);
  expect(location.searchParams.get('state')).toBe(state);
  expect(location.searchParams.get('iss')).toBe(baseUrl);
  expect(location.searchParams.has('code')).toBe(false);
  return location;
}

// Tests

describe('discovery metadata', () => {
  it('serves RFC 8414 authorization server metadata', async () => {
    const res = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/authorize`,
      token_endpoint: `${baseUrl}/token`,
      registration_endpoint: `${baseUrl}/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
      scopes_supported: [...SCOPES],
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('serves RFC 9728 protected resource metadata for /mcp', async () => {
    const res = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/mcp`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      resource,
      authorization_servers: [baseUrl],
      scopes_supported: [...SCOPES],
      resource_name: 'Acctelligence',
    });
  });
});

describe('POST /register', () => {
  it('registers a public client without a secret', async () => {
    const res = await register({
      client_name: 'Public',
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: 'none',
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      client_name: 'Public',
      redirect_uris: [TEST_REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
    expect(body.client_id).toMatch(/^cl_/);
    expect(typeof body.client_id_issued_at).toBe('number');
    expect(body).not.toHaveProperty('client_secret');
    expect(body).not.toHaveProperty('client_secret_expires_at');
  });

  it.each(['client_secret_basic', 'client_secret_post'])('registers a confidential %s client', async (method) => {
    const res = await register({ redirect_uris: ['https://app.example.com/cb'], token_endpoint_auth_method: method });
    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.token_endpoint_auth_method).toBe(method);
    expect(body.client_secret).toMatch(/^cs_/);
    expect(body.client_secret_expires_at).toBe(0);
  });

  it('defaults to client_secret_basic when the method is omitted', async () => {
    const client = await registerWith([TEST_REDIRECT_URI]);
    expect(client.authMethod).toBe('client_secret_basic');
    expect(client.clientSecret).toMatch(/^cs_/);
    await tokensFrom(await exchangeCode(client, await authorizeCode(client)));
  });

  it.each([
    ['a custom scheme', 'cursor://oauth/callback'],
    ['http on a non-loopback host', 'http://app.example.com/callback'],
    ['a fragment', 'https://app.example.com/callback#frag'],
    ['a relative URI', '/callback'],
  ])('rejects a redirect URI with %s', async (_label, uri) => {
    const res = await register({ redirect_uris: [uri], token_endpoint_auth_method: 'none' });
    await expectOAuthError(res, 400, 'invalid_redirect_uri');
  });

  it('rejects missing redirect_uris', async () => {
    await expectOAuthError(await register({ client_name: 'x' }), 400, 'invalid_redirect_uri');
  });

  it('rejects an unknown auth method', async () => {
    const res = await register({ redirect_uris: [TEST_REDIRECT_URI], token_endpoint_auth_method: 'private_key_jwt' });
    await expectOAuthError(res, 400, 'invalid_client_metadata');
  });

  it.each([
    ['malformed JSON', '{"redirect_uris": ['],
    ['a JSON array', '[]'],
    ['a JSON string', '"text"'],
  ])('rejects %s as invalid_client_metadata', async (_label, body) => {
    await expectOAuthError(await register(body), 400, 'invalid_client_metadata');
  });
});

describe('GET /authorize', () => {
  let client: RegisteredClient;
  let challenge: string;
  const state = 'state-123';

  beforeAll(async () => {
    client = await registerClient(baseUrl);
    challenge = pkcePair().challenge;
  });

  it('renders a 400 page for an unknown client and never redirects', async () => {
    const res = await getAuthorize(authorizeUrl({ ...client, clientId: 'cl_unknown' }, challenge, state));
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
  });

  it('renders a 400 page for an unregistered redirect URI and never redirects', async () => {
    const res = await getAuthorize(authorizeUrl(client, challenge, state, { redirectUri: 'https://evil.example/cb' }));
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
    expect(await res.text()).toContain('redirect');
  });

  it.each([
    ['missing PKCE challenge', { code_challenge: undefined }, 'invalid_request'],
    ['missing PKCE method', { code_challenge_method: undefined }, 'invalid_request'],
    ['plain PKCE', { code_challenge_method: 'plain' }, 'invalid_request'],
    ['a short code_challenge', { code_challenge: 'abc' }, 'invalid_request'],
    ['response_type=token', { response_type: 'token' }, 'unsupported_response_type'],
    ['an unknown scope', { scope: 'accounts:read admin' }, 'invalid_scope'],
    ['a foreign resource', { resource: 'https://other.example/mcp' }, 'invalid_target'],
  ])('redirects with an error for %s', async (_label, params, error) => {
    const res = await getAuthorize(authorizeUrl(client, challenge, state, { params }));
    expectErrorRedirect(res, error, state);
  });

  it('rejects duplicated parameters with invalid_request', async () => {
    const url = authorizeUrl(client, challenge, state, { params: { scope: 'accounts:read' } });
    url.searchParams.append('scope', 'contacts:export');
    expectErrorRedirect(await getAuthorize(url), 'invalid_request', state);
  });

  it('serves the consent page with strict security headers', async () => {
    const res = await getAuthorize(authorizeUrl(client, challenge, state));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain(`form-action 'self' ${new URL(TEST_REDIRECT_URI).origin}`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain('127.0.0.1:8976');
    for (const scope of SCOPES) expect(html).toContain(scope);
  });

  it('HTML-escapes the client name', async () => {
    const evil = await registerWith([TEST_REDIRECT_URI], {
      client_name: '<script>alert(1)</script>',
      token_endpoint_auth_method: 'none',
    });
    const res = await getAuthorize(authorizeUrl(evil, challenge, state));
    const html = await res.text();
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('accepts a loopback redirect URI on a different port', async () => {
    const redirectUri = 'http://127.0.0.1:41234/callback';
    const grant = await authorizeCode(client, { redirectUri });
    const tokens = await tokensFrom(await exchangeCode(client, grant));
    expect(tokens.access_token).toMatch(/^at_/);
  });

  it('rejects an https redirect URI on a different port', async () => {
    const httpsClient = await registerWith(['https://app.example.com/cb'], { token_endpoint_auth_method: 'none' });
    const res = await getAuthorize(
      authorizeUrl(httpsClient, challenge, state, { redirectUri: 'https://app.example.com:8443/cb' }),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });
});

describe('POST /authorize', () => {
  let client: RegisteredClient;

  beforeAll(async () => {
    client = await registerClient(baseUrl);
  });

  it('blocks a foreign Origin with 403', async () => {
    const { requestId } = await startAuthorization(client);
    const res = await submitConsent(
      { request_id: requestId, email: TEST_USER.email, password: TEST_USER.password, decision: 'approve' },
      'https://evil.example',
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('location')).toBeNull();
  });

  it('gives the same message for a wrong password and an unknown email', async () => {
    const { requestId } = await startAuthorization(client);
    const wrongPassword = await approve(requestId, { password: 'not-the-password' });
    const unknownEmail = await approve(requestId, { email: 'nobody@acctelligence.dev' });
    const errorText = async (res: Response) => {
      expect(res.status).toBe(200);
      return /<p class="error"[^>]*>([^<]*)<\/p>/.exec(await res.text())?.[1];
    };
    const [a, b] = [await errorText(wrongPassword), await errorText(unknownEmail)];
    expect(a).toBe('Invalid email or password');
    expect(b).toBe(a);
    expect((await approve(requestId)).status).toBe(303);
  });

  it('redirects with access_denied when the user denies', async () => {
    const { requestId, state } = await startAuthorization(client);
    const res = await submitConsent({ request_id: requestId, decision: 'deny' });
    expect(res.status).toBe(303);
    expectErrorRedirect(res, 'access_denied', state);
    expect((await approve(requestId)).status).toBe(400);
  });

  it('rejects an unknown request_id', async () => {
    const res = await approve('par_does-not-exist');
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('expired');
  });

  it('rejects an expired request_id', async () => {
    const { requestId } = await startAuthorization(client);
    await server.db.query(
      "UPDATE oauth_pending_authorizations SET expires_at = now() - interval '1 second' WHERE id = $1",
      [requestId],
    );
    const res = await approve(requestId);
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });

  it('mints only one code when approval is submitted twice at once', async () => {
    const solo = await registerClient(baseUrl);
    const { requestId } = await startAuthorization(solo);
    const statuses = (await Promise.all([approve(requestId), approve(requestId)])).map((res) => res.status);
    expect(statuses.sort()).toEqual([303, 400]);
    const { rows } = await server.db.query<{ codes: number }>(
      `SELECT count(*) AS codes FROM oauth_authorization_codes c JOIN oauth_grants g ON g.id = c.grant_id
       WHERE g.client_id = $1`,
      [solo.clientId],
    );
    expect(rows[0]?.codes).toBe(1);
  });
});

describe('POST /token: authorization_code', () => {
  let client: RegisteredClient;

  beforeAll(async () => {
    client = await registerClient(baseUrl);
  });

  it('issues tokens with no-store headers', async () => {
    const res = await exchangeCode(client, await authorizeCode(client));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('pragma')).toBe('no-cache');
    const tokens = await tokensFrom(res);
    expect(tokens).toEqual({
      access_token: expect.stringMatching(/^at_/) as unknown,
      token_type: 'Bearer',
      expires_in: server.config.oauth.accessTokenTtlSeconds,
      refresh_token: expect.stringMatching(/^rt_/) as unknown,
      scope: SCOPES.join(' '),
    });
  });

  it('issues tokens limited to the requested scope', async () => {
    const tokens = await tokensFrom(
      await exchangeCode(client, await authorizeCode(client, { scope: 'accounts:read' })),
    );
    expect(tokens.scope).toBe('accounts:read');
  });

  it('rejects a wrong code_verifier', async () => {
    const grant = await authorizeCode(client);
    await expectOAuthError(
      await exchangeCode(client, { ...grant, verifier: pkcePair().verifier }),
      400,
      'invalid_grant',
    );
  });

  it('rejects a mismatched redirect_uri', async () => {
    const grant = await authorizeCode(client);
    const res = await exchangeCode(client, grant, { redirect_uri: 'http://127.0.0.1:8976/other' });
    await expectOAuthError(res, 400, 'invalid_grant');
  });

  it('rejects a code issued to another client', async () => {
    const other = await registerClient(baseUrl);
    const grant = await authorizeCode(client);
    await expectOAuthError(await exchangeCode(other, grant), 400, 'invalid_grant');
  });

  it('rejects an expired code', async () => {
    const grant = await authorizeCode(client);
    await server.db.query(
      "UPDATE oauth_authorization_codes SET expires_at = now() - interval '1 second' WHERE code_hash = $1",
      [sha256(grant.code)],
    );
    await expectOAuthError(await exchangeCode(client, grant), 400, 'invalid_grant');
  });

  it('rejects a resource other than the MCP server with invalid_target', async () => {
    const grant = await authorizeCode(client);
    const res = await exchangeCode(client, grant, { resource: 'https://other.example/mcp' });
    await expectOAuthError(res, 400, 'invalid_target');
  });

  it('revokes the grant when a code is replayed', async () => {
    const grant = await authorizeCode(client);
    const first = await tokensFrom(await exchangeCode(client, grant));
    expect(await toolNames(await listTools(first.access_token))).toHaveLength(5);

    await expectOAuthError(await exchangeCode(client, grant), 400, 'invalid_grant');
    await expectMcpUnauthorized(first.access_token);
    await expectOAuthError(await refresh(client, first.refresh_token), 400, 'invalid_grant');
  });

  it('rejects an unsupported grant_type', async () => {
    const res = await tokenRequest(client, { grant_type: 'password', username: 'a', password: 'b' });
    await expectOAuthError(res, 400, 'unsupported_grant_type');
  });

  it('rejects duplicated parameters', async () => {
    const form = new URLSearchParams({ grant_type: 'authorization_code', client_id: client.clientId });
    form.append('code', 'a');
    form.append('code', 'b');
    const res = await fetch(`${baseUrl}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    await expectOAuthError(res, 400, 'invalid_request');
  });
});

describe('POST /token: refresh_token', () => {
  it('rotates the refresh token and rejects the old one', async () => {
    const tokens = await obtainTokens(baseUrl);
    const next = await tokensFrom(await refresh(tokens.client, tokens.refreshToken));
    expect(next.refresh_token).not.toBe(tokens.refreshToken);
    expect(next.access_token).not.toBe(tokens.accessToken);
    expect(next.scope).toBe(SCOPES.join(' '));
    expect(await toolNames(await listTools(next.access_token))).toHaveLength(5);

    await expectOAuthError(await refresh(tokens.client, tokens.refreshToken), 400, 'invalid_grant');
  });

  it('revokes the whole grant when a used refresh token is reused', async () => {
    const tokens = await obtainTokens(baseUrl);
    const next = await tokensFrom(await refresh(tokens.client, tokens.refreshToken));
    await expectOAuthError(await refresh(tokens.client, tokens.refreshToken), 400, 'invalid_grant');

    await expectMcpUnauthorized(next.access_token);
    await expectOAuthError(await refresh(tokens.client, next.refresh_token), 400, 'invalid_grant');
  });

  it('narrows scope on request and keeps the full grant for later refreshes', async () => {
    const tokens = await obtainTokens(baseUrl);
    const narrow = await tokensFrom(await refresh(tokens.client, tokens.refreshToken, { scope: 'accounts:read' }));
    expect(narrow.scope).toBe('accounts:read');
    const full = await tokensFrom(await refresh(tokens.client, narrow.refresh_token));
    expect(full.scope).toBe(SCOPES.join(' '));
  });

  it('rejects scope escalation and leaves the refresh token usable', async () => {
    const tokens = await obtainTokens(baseUrl, { scope: 'accounts:read' });
    const res = await refresh(tokens.client, tokens.refreshToken, { scope: 'accounts:read contacts:export' });
    await expectOAuthError(res, 400, 'invalid_scope');
    expect((await tokensFrom(await refresh(tokens.client, tokens.refreshToken))).scope).toBe('accounts:read');
  });

  it('rejects a foreign resource with invalid_target', async () => {
    const tokens = await obtainTokens(baseUrl);
    const res = await refresh(tokens.client, tokens.refreshToken, { resource: 'https://other.example/mcp' });
    await expectOAuthError(res, 400, 'invalid_target');
  });

  it('rejects a refresh token from another client', async () => {
    const tokens = await obtainTokens(baseUrl);
    const other = await registerClient(baseUrl);
    await expectOAuthError(await refresh(other, tokens.refreshToken), 400, 'invalid_grant');
  });

  it('rejects an expired refresh token and leaves the grant live', async () => {
    const tokens = await obtainTokens(baseUrl);
    await server.db.query("UPDATE oauth_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [
      sha256(tokens.refreshToken),
    ]);
    await expectOAuthError(await refresh(tokens.client, tokens.refreshToken), 400, 'invalid_grant');
    // An expired token was never used, so it does not count as reuse.
    expect(await toolNames(await listTools(tokens.accessToken))).toHaveLength(5);
  });
});

describe('grant_types', () => {
  it('defaults to both grant types when omitted and issues a refresh token', async () => {
    const res = await register({ redirect_uris: [TEST_REDIRECT_URI], token_endpoint_auth_method: 'none' });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { client_id: string; grant_types: string[] };
    expect(body.grant_types).toEqual(['authorization_code', 'refresh_token']);
    const client: RegisteredClient = {
      clientId: body.client_id,
      authMethod: 'none',
      redirectUri: TEST_REDIRECT_URI,
    };
    const tokens = await tokensFrom(await exchangeCode(client, await authorizeCode(client)));
    expect(tokens.refresh_token).toMatch(/^rt_/);
  });

  it('gives an authorization_code-only client no refresh token and rejects its refresh requests', async () => {
    const res = await register({
      redirect_uris: [TEST_REDIRECT_URI],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code'],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { client_id: string; grant_types: string[] };
    expect(body.grant_types).toEqual(['authorization_code']);
    const client: RegisteredClient = { clientId: body.client_id, authMethod: 'none', redirectUri: TEST_REDIRECT_URI };

    const tokens = await tokensFrom(await exchangeCode(client, await authorizeCode(client)));
    expect(tokens.access_token).toMatch(/^at_/);
    expect(tokens).not.toHaveProperty('refresh_token');

    const other = await obtainTokens(baseUrl);
    await expectOAuthError(await refresh(client, other.refreshToken), 400, 'unauthorized_client');
  });
});

describe('purgeExpired', () => {
  const expire = (table: string, column: string, values: string[]) =>
    server.db.query(`UPDATE ${table} SET expires_at = now() - interval '1 second' WHERE ${column} = ANY($1::text[])`, [
      values,
    ]);

  it('keeps a consumed code, so a replay after a purge still revokes the grant', async () => {
    const client = await registerClient(baseUrl);
    const grant = await authorizeCode(client);
    const first = await tokensFrom(await exchangeCode(client, grant));
    await purgeExpired(server.db);

    await expectOAuthError(await exchangeCode(client, grant), 400, 'invalid_grant');
    await expectMcpUnauthorized(first.access_token);
  });

  it('keeps a rotated refresh token, so reuse after a purge still revokes the grant', async () => {
    const tokens = await obtainTokens(baseUrl);
    const next = await tokensFrom(await refresh(tokens.client, tokens.refreshToken));
    await purgeExpired(server.db);

    await expectOAuthError(await refresh(tokens.client, tokens.refreshToken), 400, 'invalid_grant');
    await expectMcpUnauthorized(next.access_token);
  });

  it('removes expired pending authorizations, codes and tokens', async () => {
    const client = await registerClient(baseUrl);
    const { requestId } = await startAuthorization(client);
    const grant = await authorizeCode(client);
    const tokens = await obtainTokens(baseUrl);
    const codeHash = sha256(grant.code);
    const tokenHashes = [sha256(tokens.accessToken), sha256(tokens.refreshToken)];
    await expire('oauth_pending_authorizations', 'id', [requestId]);
    await expire('oauth_authorization_codes', 'code_hash', [codeHash]);
    await expire('oauth_tokens', 'token_hash', tokenHashes);

    const purged = await purgeExpired(server.db);
    expect(purged.pendingAuthorizations).toBeGreaterThanOrEqual(1);
    expect(purged.authorizationCodes).toBeGreaterThanOrEqual(1);
    expect(purged.tokens).toBeGreaterThanOrEqual(2);
    const left = async (sql: string, values: string[]) => (await server.db.query(sql, [values])).rowCount;
    expect(await left('SELECT 1 FROM oauth_pending_authorizations WHERE id = ANY($1::text[])', [requestId])).toBe(0);
    expect(await left('SELECT 1 FROM oauth_authorization_codes WHERE code_hash = ANY($1::text[])', [codeHash])).toBe(0);
    expect(await left('SELECT 1 FROM oauth_tokens WHERE token_hash = ANY($1::text[])', tokenHashes)).toBe(0);
  });
});

describe('POST /token: confidential clients', () => {
  it.each(['client_secret_basic', 'client_secret_post'] as const)('authenticates with %s', async (authMethod) => {
    const tokens = await obtainTokens(baseUrl, { authMethod });
    expect(tokens.accessToken).toMatch(/^at_/);
    const next = await tokensFrom(await refresh(tokens.client, tokens.refreshToken));
    expect(next.access_token).toMatch(/^at_/);
  });

  it('rejects a wrong secret with 401 invalid_client and a Basic challenge', async () => {
    const client = await registerClient(baseUrl, 'client_secret_basic');
    const grant = await authorizeCode(client);
    const res = await exchangeCode({ ...client, clientSecret: 'cs_wrong' }, grant);
    expect(res.headers.get('www-authenticate')).toMatch(/^Basic/);
    await expectOAuthError(res, 401, 'invalid_client');
  });

  it('rejects a wrong client_secret_post secret with 401 invalid_client', async () => {
    const client = await registerClient(baseUrl, 'client_secret_post');
    const grant = await authorizeCode(client);
    await expectOAuthError(await exchangeCode({ ...client, clientSecret: 'cs_wrong' }, grant), 401, 'invalid_client');
  });

  it('rejects a basic client that authenticates in the body', async () => {
    const client = await registerClient(baseUrl, 'client_secret_basic');
    const grant = await authorizeCode(client);
    const res = await exchangeCode({ ...client, authMethod: 'client_secret_post' }, grant);
    await expectOAuthError(res, 401, 'invalid_client');
  });

  it('rejects a post client that authenticates with Basic', async () => {
    const client = await registerClient(baseUrl, 'client_secret_post');
    const grant = await authorizeCode(client);
    const res = await exchangeCode({ ...client, authMethod: 'client_secret_basic' }, grant);
    await expectOAuthError(res, 401, 'invalid_client');
  });

  it('rejects a confidential client that sends no secret', async () => {
    const client = await registerClient(baseUrl, 'client_secret_basic');
    const grant = await authorizeCode(client);
    await expectOAuthError(await exchangeCode({ ...client, authMethod: 'none' }, grant), 401, 'invalid_client');
  });
});

describe('tokens at /mcp', () => {
  it('accepts the access token', async () => {
    const tokens = await obtainTokens(baseUrl);
    expect(await toolNames(await listTools(tokens.accessToken))).toEqual([
      'enrich_contact',
      'export_contacts',
      'get_company',
      'search_companies',
      'search_contacts',
    ]);
  });

  it('rejects a refresh token presented as a bearer token', async () => {
    const tokens = await obtainTokens(baseUrl);
    await expectMcpUnauthorized(tokens.refreshToken);
  });
});
