import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword, sha256 } from '../../src/oauth/crypto.js';
import { purgeExpired } from '../../src/services/cleanup.js';
import { enrichContact } from '../../src/services/enrichment.js';
import { createExport } from '../../src/services/exports.js';
import { startTestServer, type TestServer } from '../helpers.js';

const BOM = '﻿';
const HEADER = [
  'contact_id',
  'first_name',
  'last_name',
  'title',
  'department',
  'seniority',
  'company_id',
  'company_name',
  'company_domain',
  'company_industry',
  'company_country',
  'email',
  'linkedin',
];
const NOT_FOUND = { error: 'Export not found or expired' };
const INJECTED_ID = 'cnt_990001';

interface Contact {
  id: string;
  email: string;
  linkedin_url: string;
}

let server: TestServer;
let enricherId: string;
let otherUserId: string;
let contacts: Contact[];

async function createUser(): Promise<string> {
  const email = `exports-${randomBytes(6).toString('hex')}@acctelligence.dev`;
  const { rows } = await server.db.query<{ id: string }>(
    `INSERT INTO users (email, display_name, password_hash) VALUES ($1, 'Exports Test', $2) RETURNING id`,
    [email, await hashPassword('exports-test-password')],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error('user insert returned no row');
  return id;
}

const exportFor = (userId: string, contactIds: string[]) =>
  createExport(server.db, { userId, contactIds, baseUrl: server.baseUrl, ttlSeconds: 900 });

const tokenOf = (downloadUrl: string) => downloadUrl.split('/exports/')[1] ?? '';

/** Reads the quoted CSV that the export creates. */
function parseCsv(text: string): string[][] {
  const lines = text.slice(BOM.length).split('\r\n');
  expect(lines.pop()).toBe('');
  return lines.map((line) =>
    [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((m) => (m[1] ?? '').replaceAll('""', '"')),
  );
}

async function download(downloadUrl: string) {
  const res = await fetch(downloadUrl);
  const text = res.status === 200 ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()) : '';
  return { res, text };
}

beforeAll(async () => {
  server = await startTestServer();
  [enricherId, otherUserId] = await Promise.all([createUser(), createUser()]);
  contacts = (
    await server.db.query<Contact>(
      `SELECT id, email, linkedin_url FROM contacts
       WHERE email IS NOT NULL AND linkedin_url IS NOT NULL
       ORDER BY substring(id from 5)::int LIMIT 3`,
    )
  ).rows;
  expect(contacts).toHaveLength(3);
});

afterAll(async () => {
  await server.db.query('DELETE FROM contacts WHERE id = $1', [INJECTED_ID]);
  await server.db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[enricherId, otherUserId]]);
  await server.close();
});

describe('export download', () => {
  it('serves the CSV with download headers, BOM, CRLF and a header row', async () => {
    const [a] = contacts as [Contact];
    const created = await exportFor(enricherId, [a.id]);
    expect(created).toMatchObject({ rowCount: 1, enrichedCount: 0 });
    expect(created.downloadUrl).toMatch(new RegExp(`^${server.baseUrl}/exports/exp_[A-Za-z0-9_-]{43}$`));

    const { res, text } = await download(created.downloadUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    const { rows } = await server.db.query<{ day: string }>(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYYMMDD') AS day FROM exports WHERE token_hash = $1`,
      [sha256(tokenOf(created.downloadUrl))],
    );
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="contacts-${rows[0]?.day}.csv"`);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    expect(text.startsWith(BOM)).toBe(true);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    const [header, row] = parseCsv(text);
    expect(header).toEqual(HEADER);
    expect(row?.[0]).toBe(a.id);
    expect(row).toHaveLength(HEADER.length);
  });

  it('keeps the requested order and drops duplicate ids', async () => {
    const [a, b, c] = contacts as [Contact, Contact, Contact];
    const created = await exportFor(enricherId, [c.id, a.id, c.id, b.id, a.id]);
    expect(created.rowCount).toBe(3);
    const { text } = await download(created.downloadUrl);
    expect(
      parseCsv(text)
        .slice(1)
        .map((r) => r[0]),
    ).toEqual([c.id, a.id, b.id]);
  });

  it('links stay valid for more than one download', async () => {
    const created = await exportFor(enricherId, [(contacts[0] as Contact).id]);
    expect((await download(created.downloadUrl)).res.status).toBe(200);
    expect((await download(created.downloadUrl)).res.status).toBe(200);
  });
});

describe('enrichment gating', () => {
  it('fills email and LinkedIn only for contacts the exporting user enriched', async () => {
    const [a, b] = contacts as [Contact, Contact];
    await enrichContact(server.db, enricherId, a.id);

    const mine = await exportFor(enricherId, [a.id, b.id]);
    expect(mine.enrichedCount).toBe(1);
    const [, rowA, rowB] = parseCsv((await download(mine.downloadUrl)).text);
    expect(rowA?.slice(-2)).toEqual([a.email, a.linkedin_url]);
    expect(rowB?.slice(-2)).toEqual(['', '']);

    const theirs = await exportFor(otherUserId, [a.id, b.id]);
    expect(theirs.enrichedCount).toBe(0);
    const [, otherA, otherB] = parseCsv((await download(theirs.downloadUrl)).text);
    expect(otherA?.slice(-2)).toEqual(['', '']);
    expect(otherB?.slice(-2)).toEqual(['', '']);
    expect(otherA?.slice(0, -2)).toEqual(rowA?.slice(0, -2));
  });
});

describe('CSV injection', () => {
  it('prefixes formula cells with a quote', async () => {
    const formula = '=HYPERLINK("http://evil.example","click")';
    await server.db.query(
      `INSERT INTO contacts (id, company_id, first_name, last_name, title, department, seniority)
       SELECT $1, id, $2, '+SUM(A1)', '@cmd', '-1', 'junior' FROM companies ORDER BY id LIMIT 1`,
      [INJECTED_ID, formula],
    );
    try {
      const created = await exportFor(enricherId, [INJECTED_ID]);
      const { text } = await download(created.downloadUrl);
      const [, row] = parseCsv(text);
      expect(row?.slice(0, 5)).toEqual([INJECTED_ID, `'${formula}`, "'+SUM(A1)", "'@cmd", "'-1"]);
      expect(text).toContain(`"'=HYPERLINK(""http://evil.example"",""click"")"`);
    } finally {
      await server.db.query('DELETE FROM contacts WHERE id = $1', [INJECTED_ID]);
    }
  });
});

describe('missing and expired links', () => {
  const expectNotFound = async (url: string) => {
    const res = await fetch(url);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual(NOT_FOUND);
  };

  it('answers 404 for an expired link', async () => {
    const created = await exportFor(enricherId, [(contacts[0] as Contact).id]);
    await server.db.query(`UPDATE exports SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [
      sha256(tokenOf(created.downloadUrl)),
    ]);
    await expectNotFound(created.downloadUrl);
  });

  it.each([
    ['an unknown token', `exp_${randomBytes(32).toString('base64url')}`],
    ['garbage', 'not-a-token'],
    ['an oversized token', 'x'.repeat(500)],
  ])('answers the same 404 for %s', async (_label, token) => {
    await expectNotFound(`${server.baseUrl}/exports/${token}`);
  });
});

describe('storage', () => {
  it('stores only the sha256 of the token', async () => {
    const created = await exportFor(enricherId, [(contacts[0] as Contact).id]);
    const token = tokenOf(created.downloadUrl);
    const { rows } = await server.db.query<{ row: string }>(
      'SELECT row_to_json(e)::text AS row FROM exports e WHERE user_id = $1',
      [enricherId],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const { row } of rows) expect(row).not.toContain(token);
    const hashed = await server.db.query('SELECT 1 FROM exports WHERE token_hash = $1', [sha256(token)]);
    expect(hashed.rowCount).toBe(1);
  });

  it('purgeExpired removes expired exports and keeps live ones', async () => {
    const id = (contacts[0] as Contact).id;
    const [expired, live] = await Promise.all([exportFor(otherUserId, [id]), exportFor(otherUserId, [id])]);
    const expiredHash = sha256(tokenOf(expired.downloadUrl));
    const liveHash = sha256(tokenOf(live.downloadUrl));
    await server.db.query(`UPDATE exports SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [
      expiredHash,
    ]);

    const purged = await purgeExpired(server.db);
    expect(purged.exports).toBeGreaterThanOrEqual(1);
    const { rows } = await server.db.query<{ token_hash: string }>(
      'SELECT token_hash FROM exports WHERE token_hash = ANY($1::text[])',
      [[expiredHash, liveHash]],
    );
    expect(rows.map((r) => r.token_hash)).toEqual([liveHash]);
    expect((await download(live.downloadUrl)).res.status).toBe(200);
  });
});
