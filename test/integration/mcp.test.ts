import {
  Client,
  ProtocolError,
  ProtocolErrorCode,
  StreamableHTTPClientTransport,
  type CallToolResult,
} from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomToken, sha256 } from '../../src/oauth/crypto.js';
import { obtainTokens, registerClient, startTestServer, TEST_USER, type TestServer } from '../helpers.js';

const TOOL_NAMES = ['enrich_contact', 'export_contacts', 'get_company', 'search_companies', 'search_contacts'];
const SENIORITY = ['executive', 'vp', 'director', 'manager', 'senior', 'mid', 'junior'];

let server: TestServer;
let token: string;
let client: Client;

async function connect(
  accessToken: string,
  mode: 'auto' | 'legacy' = 'auto',
): Promise<{ client: Client; close(): Promise<void> }> {
  const c = new Client({ name: 'mcp-test', version: '1.0.0' }, { versionNegotiation: { mode } });
  const transport = new StreamableHTTPClientTransport(new URL(`${server.baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  await c.connect(transport);
  return { client: c, close: () => c.close() };
}

async function call(name: string, args: Record<string, unknown>, c: Client = client): Promise<CallToolResult> {
  return c.callTool({ name, arguments: args });
}

async function ok<T>(name: string, args: Record<string, unknown>, c: Client = client): Promise<T> {
  const result = await call(name, args, c);
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  expect(JSON.parse(textOf(result))).toEqual(result.structuredContent);
  return result.structuredContent as T;
}

function textOf(result: CallToolResult): string {
  const [first] = result.content;
  if (first?.type !== 'text') throw new Error('expected a text content block');
  return first.text;
}

interface ToolError {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

async function toolError(name: string, args: Record<string, unknown>): Promise<ToolError> {
  const result = await call(name, args);
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  return JSON.parse(textOf(result)) as ToolError;
}

async function expectValidationError(name: string, args: Record<string, unknown>): Promise<void> {
  const result = await call(name, args);
  expect(result.isError).toBe(true);
  expect(textOf(result)).toContain('Input validation error');
}

async function rows<T extends object>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await server.db.query<T>(sql, params)).rows;
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const [row] = await rows<{ n: number }>(sql, params);
  return row?.n ?? 0;
}

function rawToolCall(accessToken: string | undefined, name: string, args: Record<string, unknown>): Promise<Response> {
  return fetch(`${server.baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'Mcp-Protocol-Version': '2025-11-25',
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
}

beforeAll(async () => {
  server = await startTestServer();
  token = (await obtainTokens(server.baseUrl)).accessToken;
  client = (await connect(token)).client;
});

afterAll(async () => {
  await client.close();
  await server.close();
});

describe('bearer authentication', () => {
  const resourceMetadata = () => `resource_metadata="${server.baseUrl}/.well-known/oauth-protected-resource/mcp"`;

  it('rejects a request without a token with 401 and a resource_metadata challenge', async () => {
    const res = await rawToolCall(undefined, 'search_companies', {});
    expect(res.status).toBe(401);
    const challenge = res.headers.get('www-authenticate') ?? '';
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain(resourceMetadata());
  });

  it('rejects an unknown token with 401 invalid_token', async () => {
    const res = await rawToolCall('at_not-a-real-token', 'search_companies', {});
    expect(res.status).toBe(401);
    const challenge = res.headers.get('www-authenticate') ?? '';
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain(resourceMetadata());
  });

  it('rejects a token issued for another resource with 401', async () => {
    const other = await registerClient(server.baseUrl);
    const [user] = await rows<{ id: string }>('SELECT id FROM users WHERE email = $1', [TEST_USER.email]);
    const [grant] = await rows<{ id: string }>(
      `INSERT INTO oauth_grants (client_id, user_id, scopes, resource) VALUES ($1, $2, $3, $4) RETURNING id`,
      [other.clientId, user?.id, ['accounts:read'], 'https://other.example/mcp'],
    );
    const foreign = randomToken('at');
    await server.db.query(
      `INSERT INTO oauth_tokens (token_hash, grant_id, kind, scopes, expires_at)
       VALUES ($1, $2, 'access', $3, now() + interval '1 hour')`,
      [sha256(foreign), grant?.id, ['accounts:read']],
    );

    const res = await rawToolCall(foreign, 'search_companies', {});
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });

  it('makes the SDK client fail to connect without a token', async () => {
    const c = new Client({ name: 'mcp-test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await expect(c.connect(new StreamableHTTPClientTransport(new URL(`${server.baseUrl}/mcp`)))).rejects.toThrow();
  });
});

describe('tool discovery', () => {
  it.each(['auto', 'legacy'] as const)('lists exactly the five tools with schemas (%s negotiation)', async (mode) => {
    const session = await connect(token, mode);
    try {
      if (mode === 'auto') {
        expect(session.client.getProtocolEra()).toBe('modern');
        expect(session.client.getNegotiatedProtocolVersion()).toBe('2026-07-28');
      } else {
        expect(session.client.getProtocolEra()).toBe('legacy');
      }
      expect(session.client.getServerVersion()?.name).toBe('acctelligence');

      const { tools } = await session.client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(TOOL_NAMES);
      for (const tool of tools) {
        expect(tool.title, tool.name).toBeTruthy();
        expect(tool.description, tool.name).toBeTruthy();
        expect(tool.inputSchema.type).toBe('object');
        expect(tool.outputSchema?.type).toBe('object');
        expect(tool.annotations?.openWorldHint).toBe(false);
      }

      const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
      for (const name of ['search_companies', 'get_company', 'search_contacts'])
        expect(byName[name]?.annotations?.readOnlyHint).toBe(true);
      expect(byName.enrich_contact?.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true });
      expect(byName.export_contacts?.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false });
      expect(byName.get_company?.inputSchema.required).toEqual(['companyId']);
      expect(byName.enrich_contact?.inputSchema.required).toEqual(['contactId']);
      expect(byName.export_contacts?.inputSchema.required).toEqual(['contactIds']);
      expect(Object.keys(byName.search_companies?.inputSchema.properties ?? {}).sort()).toEqual([
        'country',
        'limit',
        'query',
      ]);

      const search = await ok<{ results: unknown[] }>('search_companies', { limit: 1 }, session.client);
      expect(search.results).toHaveLength(1);
    } finally {
      await session.close();
    }
  });
});

interface CompanySummary {
  id: string;
  name: string;
  industry: string;
  employees: number;
  country: string;
}

interface CompanyDetails extends CompanySummary {
  website: string;
  domain: string;
  countryCode: string;
  city: string;
  foundedYear: number | null;
  description: string;
  tags: string[];
  contactCount: number;
}

interface ContactSummary {
  id: string;
  name: string;
  title: string;
  department: string;
  seniority: string;
  companyId: string;
  companyName: string;
}

describe('search_companies', () => {
  it('finds only AI-tagged Australian companies for the assignment example', async () => {
    const out = await ok<{ results: CompanySummary[]; total: number }>('search_companies', {
      query: 'AI companies',
      country: 'Australia',
      limit: 10,
    });
    expect(out.results.length).toBeGreaterThanOrEqual(3);
    expect(out.results.length).toBeLessThanOrEqual(10);
    expect(out.total).toBeGreaterThanOrEqual(out.results.length);

    for (const company of out.results) {
      expect(Object.keys(company).sort()).toEqual(['country', 'employees', 'id', 'industry', 'name']);
      expect(company.id).toMatch(/^cmp_\d+$/);
      expect(company.name).toBeTruthy();
      expect(company.industry).toBeTruthy();
      expect(Number.isInteger(company.employees)).toBe(true);
      expect(company.country).toBe('Australia');
    }

    const tagged = await rows<{ id: string }>(
      `SELECT id FROM companies WHERE id = ANY($1) AND country_code = 'AU' AND 'ai' = ANY(tags)`,
      [out.results.map((c) => c.id)],
    );
    expect(tagged).toHaveLength(out.results.length);
  });

  it('returns every Australian AI company in the seed', async () => {
    const out = await ok<{ results: CompanySummary[]; total: number }>('search_companies', {
      query: 'AI companies',
      country: 'Australia',
      limit: 50,
    });
    const expected = await rows<{ id: string }>(
      `SELECT id FROM companies WHERE country_code = 'AU' AND industry = 'Artificial Intelligence'`,
    );
    expect(out.results.map((c) => c.id)).toEqual(expect.arrayContaining(expected.map((r) => r.id)));
  });

  it.each(['AU', 'au', 'australia'])('accepts the country as %s', async (country) => {
    const viaAlias = await ok<{ results: CompanySummary[]; total: number }>('search_companies', {
      country,
      limit: 50,
    });
    const viaName = await ok<{ results: CompanySummary[]; total: number }>('search_companies', {
      country: 'Australia',
      limit: 50,
    });
    expect(viaAlias).toEqual(viaName);
    expect(viaAlias.total).toBe(await count(`SELECT count(*) AS n FROM companies WHERE country_code = 'AU'`));
    expect(viaAlias.results.every((c) => c.country === 'Australia')).toBe(true);
  });

  it('lists the largest companies first when no query is given', async () => {
    const out = await ok<{ results: CompanySummary[]; total: number }>('search_companies', { limit: 5 });
    expect(out.total).toBe(100);
    expect(out.results).toHaveLength(5);
    const employees = out.results.map((c) => c.employees);
    expect(employees).toEqual([...employees].sort((a, b) => b - a));
  });

  it('rejects an unknown country and lists the known ones', async () => {
    const { error } = await toolError('search_companies', { country: 'Atlantis' });
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toContain('Atlantis');
    expect(error.details?.knownCountries).toEqual(expect.arrayContaining(['Australia', 'New Zealand']));
  });

  it('treats SQL-looking text as plain search input', async () => {
    const out = await ok<{ results: CompanySummary[]; total: number }>('search_companies', {
      query: "'; DROP TABLE companies; -- ' OR 1=1",
    });
    expect(Array.isArray(out.results)).toBe(true);
    expect(await count('SELECT count(*) AS n FROM companies')).toBe(100);
  });

  it.each([
    ['limit 0', { limit: 0 }],
    ['limit 51', { limit: 51 }],
    ['a query over 200 characters', { query: 'a'.repeat(201) }],
  ])('rejects %s', async (_label, args) => {
    await expectValidationError('search_companies', args);
  });
});

describe('get_company', () => {
  it('returns the full profile', async () => {
    const [row] = await rows<{ id: string; contacts: number }>(
      `SELECT c.id, (SELECT count(*) FROM contacts ct WHERE ct.company_id = c.id) AS contacts
       FROM companies c WHERE c.industry = 'Artificial Intelligence' ORDER BY substring(c.id from 5)::int LIMIT 1`,
    );
    const company = await ok<CompanyDetails>('get_company', { companyId: row?.id });

    expect(Object.keys(company).sort()).toEqual(
      [
        'city',
        'contactCount',
        'country',
        'countryCode',
        'description',
        'domain',
        'employees',
        'foundedYear',
        'id',
        'industry',
        'name',
        'tags',
        'website',
      ].sort(),
    );
    expect(company.id).toBe(row?.id);
    expect(company.website).toBe(`https://${company.domain}`);
    expect(company.countryCode).toMatch(/^[A-Z]{2}$/);
    expect(company.description).toBeTruthy();
    expect(company.tags).toEqual(expect.arrayContaining(['ai', 'machine learning']));
    expect(company.contactCount).toBe(row?.contacts);
    expect(company.foundedYear === null || Number.isInteger(company.foundedYear)).toBe(true);
  });

  it('reports a missing company as NOT_FOUND', async () => {
    const { error } = await toolError('get_company', { companyId: 'cmp_999999' });
    expect(error.code).toBe('NOT_FOUND');
    expect(error.message).toContain('cmp_999999');
  });

  it.each(['1', 'cnt_1', 'cmp_', "cmp_1' OR '1'='1"])('rejects the id %s', async (companyId) => {
    await expectValidationError('get_company', { companyId });
  });
});

describe('search_contacts', () => {
  async function engineeringCompany(): Promise<string> {
    const [row] = await rows<{ company_id: string }>(
      `SELECT company_id FROM contacts WHERE title ILIKE '%engineer%'
       GROUP BY company_id ORDER BY count(*) DESC, substring(company_id from 5)::int LIMIT 1`,
    );
    if (!row) throw new Error('seed has no engineers');
    return row.company_id;
  }

  it('matches job titles by case-insensitive substring within one company', async () => {
    const companyId = await engineeringCompany();
    const out = await ok<{ contacts: ContactSummary[]; total: number }>('search_contacts', {
      companyId,
      jobTitle: 'engineer',
    });
    const expected = await count(
      `SELECT count(*) AS n FROM contacts WHERE company_id = $1 AND title ILIKE '%engineer%'`,
      [companyId],
    );
    expect(out.total).toBe(expected);
    expect(out.contacts).toHaveLength(Math.min(expected, 25));
    for (const contact of out.contacts) {
      expect(contact.id).toMatch(/^cnt_\d+$/);
      expect(contact.name).toBeTruthy();
      expect(contact.title.toLowerCase()).toContain('engineer');
      expect(contact.companyId).toBe(companyId);
      expect(contact.companyName).toBeTruthy();
      expect(SENIORITY).toContain(contact.seniority);
    }

    const upper = await ok<{ contacts: ContactSummary[] }>('search_contacts', { companyId, jobTitle: 'ENGINEER' });
    expect(upper).toEqual(out);
  });

  it('orders results by seniority and returns them deterministically', async () => {
    const first = await ok<{ contacts: ContactSummary[]; total: number }>('search_contacts', {
      jobTitle: 'engineer',
      limit: 100,
    });
    const second = await ok<{ contacts: ContactSummary[]; total: number }>('search_contacts', {
      jobTitle: 'engineer',
      limit: 100,
    });
    expect(second).toEqual(first);
    const ranks = first.contacts.map((c) => SENIORITY.indexOf(c.seniority));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('applies the limit and reports the total before it', async () => {
    const out = await ok<{ contacts: ContactSummary[]; total: number }>('search_contacts', { limit: 3 });
    expect(out.contacts).toHaveLength(3);
    expect(out.total).toBe(500);
  });

  it.each(['%', '_'])('treats %s in jobTitle literally', async (jobTitle) => {
    const out = await ok<{ contacts: ContactSummary[]; total: number }>('search_contacts', { jobTitle });
    const literal = await count('SELECT count(*) AS n FROM contacts WHERE strpos(title, $1) > 0', [jobTitle]);
    expect(out.total).toBe(literal);
    expect(out.contacts).toHaveLength(Math.min(literal, 25));
  });

  it('reports an unknown company as NOT_FOUND', async () => {
    const { error } = await toolError('search_contacts', { companyId: 'cmp_999999' });
    expect(error.code).toBe('NOT_FOUND');
  });

  it.each([
    ['limit 0', { limit: 0 }],
    ['limit 101', { limit: 101 }],
    ['an empty jobTitle', { jobTitle: '' }],
    ['a malformed companyId', { companyId: 'company-1' }],
  ])('rejects %s', async (_label, args) => {
    await expectValidationError('search_contacts', args);
  });
});

describe('enrich_contact', () => {
  interface Enrichment {
    contactId: string;
    email: string | null;
    linkedin: string | null;
    enrichedAt: string;
  }

  async function contactWhere(
    condition: string,
  ): Promise<{ id: string; email: string | null; linkedin_url: string | null }> {
    const [row] = await rows<{ id: string; email: string | null; linkedin_url: string | null }>(
      `SELECT id, email, linkedin_url FROM contacts WHERE ${condition} ORDER BY substring(id from 5)::int LIMIT 1`,
    );
    if (!row) throw new Error(`no contact where ${condition}`);
    return row;
  }

  it('returns the stored email and LinkedIn URL and is idempotent', async () => {
    const contact = await contactWhere('email IS NOT NULL AND linkedin_url IS NOT NULL');
    const first = await ok<Enrichment>('enrich_contact', { contactId: contact.id });
    expect(first).toMatchObject({ contactId: contact.id, email: contact.email, linkedin: contact.linkedin_url });
    expect(Object.keys(first).sort()).toEqual(['contactId', 'email', 'enrichedAt', 'linkedin']);
    expect(new Date(first.enrichedAt).toISOString()).toBe(first.enrichedAt);

    const second = await ok<Enrichment>('enrich_contact', { contactId: contact.id });
    expect(second).toEqual(first);
  });

  it('returns null rather than inventing missing details', async () => {
    const contact = await contactWhere('email IS NULL AND linkedin_url IS NULL');
    const out = await ok<Enrichment>('enrich_contact', { contactId: contact.id });
    expect(out.email).toBeNull();
    expect(out.linkedin).toBeNull();
  });

  it('reports an unknown contact as NOT_FOUND', async () => {
    const { error } = await toolError('enrich_contact', { contactId: 'cnt_999999' });
    expect(error.code).toBe('NOT_FOUND');
  });

  it.each(['cmp_1', 'cnt_x', ''])('rejects the id %j', async (contactId) => {
    await expectValidationError('enrich_contact', { contactId });
  });
});

describe('export_contacts', () => {
  interface ExportResult {
    downloadUrl: string;
    expiresAt: string;
    rowCount: number;
    enrichedCount: number;
  }

  it('returns a download link that serves the CSV', async () => {
    const out = await ok<ExportResult>('export_contacts', { contactIds: ['cnt_2', 'cnt_1', 'cnt_2'] });
    expect(out.rowCount).toBe(2);
    expect(out.downloadUrl).toMatch(new RegExp(`^${server.baseUrl}/exports/exp_[A-Za-z0-9_-]+$`));
    expect(new Date(out.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const res = await fetch(out.downloadUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="contacts-\d{8}\.csv"$/);
    const lines = (await res.text()).replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('"contact_id"');
    expect(lines[1]).toMatch(/^"cnt_2",/);
    expect(lines[2]).toMatch(/^"cnt_1",/);
  });

  it('reports unknown ids as NOT_FOUND without creating an export', async () => {
    const before = await count('SELECT count(*) AS n FROM exports');
    const { error } = await toolError('export_contacts', { contactIds: ['cnt_1', 'cnt_999998', 'cnt_999999'] });
    expect(error.code).toBe('NOT_FOUND');
    expect(error.details?.missingIds).toEqual(['cnt_999998', 'cnt_999999']);
    expect(await count('SELECT count(*) AS n FROM exports')).toBe(before);
  });

  it.each([
    ['an empty list', { contactIds: [] }],
    ['more than 500 ids', { contactIds: Array.from({ length: 501 }, (_, i) => `cnt_${i + 1}`) }],
    ['a malformed id', { contactIds: ['cnt_1', 'cmp_1'] }],
  ])('rejects %s', async (_label, args) => {
    await expectValidationError('export_contacts', args);
  });
});

describe('scopes', () => {
  let readOnly: string;

  beforeAll(async () => {
    const tokens = await obtainTokens(server.baseUrl, { scope: 'accounts:read' });
    expect(tokens.scope).toBe('accounts:read');
    readOnly = tokens.accessToken;
  });

  it('lets an accounts:read token use the read tools', async () => {
    const session = await connect(readOnly);
    try {
      await ok('search_companies', { limit: 1 }, session.client);
      await ok('get_company', { companyId: 'cmp_1' }, session.client);
      await ok('search_contacts', { companyId: 'cmp_1' }, session.client);
    } finally {
      await session.close();
    }
  });

  // Count rows before and after to prove the tool did not run.
  it.each([
    [
      'enrich_contact',
      // Use a contact no other test enriches so any insert would change the count.
      { contactId: 'cnt_500' },
      'contacts:enrich',
      'SELECT count(*) AS n FROM contact_enrichments e JOIN users u ON u.id = e.user_id WHERE u.email = $1',
    ],
    [
      'export_contacts',
      { contactIds: ['cnt_1'] },
      'contacts:export',
      'SELECT count(*) AS n FROM exports e JOIN users u ON u.id = e.user_id WHERE u.email = $1',
    ],
  ])('answers %s with 403 insufficient_scope', async (name, args, scope, sideEffects) => {
    const before = await count(sideEffects, [TEST_USER.email]);
    const res = await rawToolCall(readOnly, name, args);
    expect(res.status).toBe(403);
    const challenge = res.headers.get('www-authenticate') ?? '';
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain(`scope="${scope}"`);
    expect(challenge).toContain('resource_metadata=');
    expect(await res.json()).toMatchObject({ error: 'insufficient_scope' });
    expect(await count(sideEffects, [TEST_USER.email])).toBe(before);
  });
});

describe('unknown tools', () => {
  it('fails a call to a tool that does not exist', async () => {
    const error = await call('delete_everything', {}).then(
      () => undefined,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(ProtocolError);
    expect((error as ProtocolError).code).toBe(ProtocolErrorCode.InvalidParams);
    expect((error as ProtocolError).message).toContain('delete_everything');
  });
});
