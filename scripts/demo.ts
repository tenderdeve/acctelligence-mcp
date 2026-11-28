/** Demo client that signs in with OAuth and runs every tool. Add --browser to approve the sign-in yourself. */
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport, type CallToolResult } from '@modelcontextprotocol/client';

const baseUrl = (process.env.PUBLIC_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const mcpUrl = `${baseUrl}/mcp`;
const browserMode = process.argv.includes('--browser');

type Json = Record<string, unknown>;
type Tokens = { access_token: string; refresh_token: string; expires_in: number; scope: string };

let stepNo = 0;
const step = (title: string) => {
  console.log(`\n${++stepNo}. ${title}`);
};
const mask = (secret: string) => `${secret.slice(0, 6)}...(${secret.length} chars)`;
/** Hides codes, tokens and export links before printing them. */
const redact = (text: string) => text.replace(/\b(?:ac|at|rt|exp)_[A-Za-z0-9_-]{20,}/g, mask);
const info = (label: string, value: unknown) => {
  console.log(`   ${label.padEnd(22)} ${redact(typeof value === 'string' ? value : JSON.stringify(value))}`);
};
const excerpt = (value: unknown, max = 200) => {
  const text = JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max)}...` : text;
};

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function getJson(url: string): Promise<Json> {
  const res = await fetch(url);
  check(res.ok, `GET ${url} -> HTTP ${res.status}`);
  return (await res.json()) as Json;
}

async function showUnauthenticated(): Promise<string> {
  step('Unauthenticated tools/list is rejected');
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  const challenge = res.headers.get('www-authenticate') ?? '';
  info('HTTP status', res.status);
  info('WWW-Authenticate', challenge);
  const prmUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
  check(res.status === 401 && prmUrl, 'expected 401 with a resource_metadata challenge');
  return prmUrl;
}

async function discover(prmUrl: string): Promise<Json> {
  step('Discovery: protected resource metadata -> authorization server metadata');
  const prm = await getJson(prmUrl);
  info('resource', prm.resource);
  info('auth servers', prm.authorization_servers);
  info('scopes', prm.scopes_supported);
  const issuer = (prm.authorization_servers as string[] | undefined)?.[0];
  check(issuer, 'PRM lists no authorization server');
  const as = await getJson(`${issuer}/.well-known/oauth-authorization-server`);
  check(as.issuer === issuer, 'AS metadata issuer does not match');
  check((as.code_challenge_methods_supported as string[]).includes('S256'), 'AS does not support S256');
  for (const key of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint'] as const) info(key, as[key]);
  info('PKCE methods', as.code_challenge_methods_supported);
  return as;
}

/** Local page that waits for the sign-in redirect and returns its URL. */
async function startCallbackServer() {
  let resolveCallback!: (url: URL) => void;
  const received = new Promise<URL>((resolve) => (resolveCallback = resolve));
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback') return void res.writeHead(404).end();
    res
      .writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      .end('Authorization complete. You can close this tab.');
    resolveCallback(url);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    redirectUri: `http://127.0.0.1:${port}/callback`,
    received,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function register(as: Json, redirectUri: string): Promise<string> {
  step('Dynamic client registration (RFC 7591)');
  const res = await fetch(as.registration_endpoint as string, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Acctelligence demo client',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
    }),
  });
  const body = (await res.json()) as Json;
  check(res.status === 201, `registration failed: ${excerpt(body)}`);
  info('client_id', body.client_id);
  info('redirect_uris', body.redirect_uris);
  return body.client_id as string;
}

async function submitConsent(consentUrl: string): Promise<void> {
  const email = process.env.DEMO_USER_EMAIL;
  const password = process.env.DEMO_USER_PASSWORD;
  check(email && password, 'DEMO_USER_EMAIL and DEMO_USER_PASSWORD must be set (or pass --browser)');
  const page = await fetch(consentUrl);
  const html = await page.text();
  check(page.status === 200, `consent page -> HTTP ${page.status}`);
  const requestId = /name="request_id" value="([^"]+)"/.exec(html)?.[1];
  check(requestId, 'consent page has no request_id');
  info('signing in as', email);
  const res = await fetch(`${baseUrl}/authorize`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: new URL(baseUrl).origin },
    body: new URLSearchParams({ request_id: requestId, email, password, decision: 'approve' }),
  });
  const location = res.headers.get('location');
  check(res.status === 303 && location, `approval failed: HTTP ${res.status}`);
  await fetch(location); // Follow the redirect like a browser would
}

async function authorize(as: Json, clientId: string, callback: Awaited<ReturnType<typeof startCallbackServer>>) {
  step('Authorization code flow with PKCE (S256)');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');
  const url = new URL(as.authorization_endpoint as string);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callback.redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    resource: mcpUrl,
  }).toString();
  info('consent URL', url.href);

  if (browserMode) console.log('   Open the consent URL in a browser and approve; waiting for the redirect...');
  else await submitConsent(url.href);
  const params = (await callback.received).searchParams;
  callback.close();

  check(
    !params.has('error'),
    `authorization error: ${params.get('error') ?? ''} ${params.get('error_description') ?? ''}`,
  );
  check(params.get('state') === state, 'state mismatch');
  check(params.get('iss') === as.issuer, 'iss mismatch (RFC 9207)');
  info('state', 'matches');
  info('iss', `${params.get('iss') ?? ''} (matches issuer)`);
  const code = params.get('code');
  check(code, 'no authorization code in callback');
  info('code', mask(code));
  return { code, verifier, redirectUri: callback.redirectUri };
}

async function tokenRequest(as: Json, form: Record<string, string>): Promise<{ status: number; body: Json }> {
  const res = await fetch(as.token_endpoint as string, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...form, resource: mcpUrl }),
  });
  return { status: res.status, body: (await res.json()) as Json };
}

function showTokens(tokens: Tokens): void {
  info('access_token', mask(tokens.access_token));
  info('refresh_token', mask(tokens.refresh_token));
  info('expires_in', `${tokens.expires_in}s`);
  info('scope', tokens.scope);
}

async function connect(accessToken: string): Promise<Client> {
  const client = new Client({ name: 'acctelligence-demo', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  await client.connect(transport);
  return client;
}

const textOf = (result: CallToolResult) => result.content.find((c) => c.type === 'text')?.text ?? '';

async function call(client: Client, name: string, args: Json): Promise<Json> {
  const result = await client.callTool({ name, arguments: args });
  check(!result.isError, `${name} failed: ${textOf(result)}`);
  const out = (result.structuredContent ?? JSON.parse(textOf(result))) as Json;
  info(name, excerpt(out));
  return out;
}

/** Tool errors come back as normal results marked isError. */
async function expectToolError(client: Client, name: string, args: Json): Promise<void> {
  const result = await client.callTool({ name, arguments: args });
  check(result.isError, `${name} unexpectedly succeeded`);
  info(`${name} ${JSON.stringify(args)}`, '-> isError: true');
  info('', textOf(result));
}

async function happyPath(client: Client): Promise<void> {
  step('Happy path: search -> details -> contacts -> enrich -> export');
  const search = await call(client, 'search_companies', { query: 'AI companies', country: 'Australia', limit: 5 });
  const company = (search.results as Json[])[0];
  check(company, 'search_companies returned no results');
  await call(client, 'get_company', { companyId: company.id });

  let contacts = await call(client, 'search_contacts', { companyId: company.id, jobTitle: 'engineer' });
  if ((contacts.contacts as Json[]).length === 0) {
    info('note', 'no engineers found; listing all contacts instead');
    contacts = await call(client, 'search_contacts', { companyId: company.id });
  }
  const found = contacts.contacts as Json[];
  check(found[0], 'company has no contacts');
  await call(client, 'enrich_contact', { contactId: found[0].id });

  const exported = await call(client, 'export_contacts', { contactIds: found.map((c) => c.id) });
  const res = await fetch(exported.downloadUrl as string);
  check(res.ok, `CSV download -> HTTP ${res.status}`);
  info('CSV', `${res.headers.get('content-type') ?? ''}, ${res.headers.get('content-disposition') ?? ''}`);
  const lines = (await res.text()).replace(/^﻿/, '').split('\r\n');
  for (const line of lines.slice(0, 3)) console.log(`     ${line}`);
}

async function errorHandling(client: Client): Promise<void> {
  step('Error handling');
  await expectToolError(client, 'search_companies', { limit: 500 });
  await expectToolError(client, 'get_company', { companyId: 'cmp_999999' });
}

async function refreshRotation(as: Json, clientId: string, tokens: Tokens): Promise<void> {
  step('Refresh token rotation and reuse detection');
  const form = { grant_type: 'refresh_token', client_id: clientId };
  const rotated = await tokenRequest(as, { ...form, refresh_token: tokens.refresh_token });
  check(rotated.status === 200, `refresh failed: ${excerpt(rotated.body)}`);
  const next = rotated.body as unknown as Tokens;
  info('new refresh', mask(next.refresh_token));
  check(next.refresh_token !== tokens.refresh_token, 'refresh token was not rotated');

  const replay = await tokenRequest(as, { ...form, refresh_token: tokens.refresh_token });
  info('old token reuse', `HTTP ${replay.status} ${excerpt(replay.body)}`);
  check(replay.status === 400 && replay.body.error === 'invalid_grant', 'old refresh token was accepted');

  const probe = await fetch(mcpUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${next.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  info('grant revoked', `new access token now gets HTTP ${probe.status}`);
  check(probe.status === 401, 'reuse did not revoke the grant');
}

async function main(): Promise<void> {
  console.log(`Acctelligence MCP demo against ${mcpUrl}`);
  const as = await discover(await showUnauthenticated());
  const callback = await startCallbackServer();
  const clientId = await register(as, callback.redirectUri);
  const { code, verifier, redirectUri } = await authorize(as, clientId, callback);

  step('Exchange the code for tokens');
  const exchange = await tokenRequest(as, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
    client_id: clientId,
  });
  check(exchange.status === 200, `token exchange failed: ${excerpt(exchange.body)}`);
  const tokens = exchange.body as unknown as Tokens;
  showTokens(tokens);

  step('Connect the MCP client with the bearer token and list tools');
  const client = await connect(tokens.access_token);
  const { tools } = await client.listTools();
  for (const tool of tools) info(tool.name, tool.title ?? '');

  await happyPath(client);
  await errorHandling(client);
  await client.close();
  await refreshRotation(as, clientId, tokens);
  console.log('\nDemo complete.');
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  const hint = message === 'fetch failed' ? ` (is the server running at ${baseUrl}?)` : '';
  console.error(`\nDemo failed: ${message}${hint}`);
  process.exit(1);
});
