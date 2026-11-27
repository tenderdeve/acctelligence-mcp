import { afterAll, describe, expect, it } from 'vitest';
import { generateSeedData, MAX_CONTACTS_PER_COMPANY } from '../../scripts/seed/generate.js';
import { createPool } from '../../src/db/pool.js';
import { verifyPassword } from '../../src/oauth/crypto.js';
import { TEST_USER, testDatabaseUrl } from '../helpers.js';

const db = createPool(testDatabaseUrl());
afterAll(() => db.end());

async function firstRow<T extends object>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<T>(sql, params);
  const [row] = rows;
  if (!row) throw new Error('Query returned no rows');
  return row;
}

const scalar = async <T>(sql: string) => (await firstRow<{ value: T }>(sql)).value;

describe('seed data', () => {
  it('is deterministic', () => {
    expect(generateSeedData()).toEqual(generateSeedData());
  });

  it('has exactly 100 companies and 500 contacts', async () => {
    expect(await scalar<number>('SELECT count(*) AS value FROM companies')).toBe(100);
    expect(await scalar<number>('SELECT count(*) AS value FROM contacts')).toBe(500);
  });

  it('gives every company between 1 and 15 contacts', async () => {
    const { rows } = await db.query<{ contacts: number }>(
      'SELECT count(ct.id) AS contacts FROM companies c LEFT JOIN contacts ct ON ct.company_id = c.id GROUP BY c.id',
    );
    expect(rows).toHaveLength(100);
    for (const { contacts } of rows) {
      expect(contacts).toBeGreaterThanOrEqual(1);
      expect(contacts).toBeLessThanOrEqual(MAX_CONTACTS_PER_COMPANY);
    }
  });

  it('has unique domains and emails, with emails on the company domain', async () => {
    expect(await scalar<number>('SELECT count(DISTINCT domain) AS value FROM companies')).toBe(100);
    const emails = await scalar<number>('SELECT count(email) AS value FROM contacts');
    expect(await scalar<number>('SELECT count(DISTINCT email) AS value FROM contacts')).toBe(emails);
    const offDomain = await scalar<number>(
      `SELECT count(*) AS value FROM contacts ct JOIN companies c ON c.id = ct.company_id
       WHERE ct.email IS NOT NULL AND split_part(ct.email, '@', 2) <> c.domain`,
    );
    expect(offDomain).toBe(0);
  });

  it('tags every AI company and places at least 3 in Australia', async () => {
    const untagged = await scalar<number>(
      `SELECT count(*) AS value FROM companies
       WHERE industry = 'Artificial Intelligence' AND NOT tags @> ARRAY['ai', 'machine learning']`,
    );
    expect(untagged).toBe(0);
    const australianAi = await scalar<number>(
      `SELECT count(*) AS value FROM companies WHERE industry = 'Artificial Intelligence' AND country_code = 'AU'`,
    );
    expect(australianAi).toBeGreaterThanOrEqual(3);
  });

  it('includes Unicode and apostrophe names', async () => {
    const unicode = await scalar<number>(
      `SELECT count(*) AS value FROM contacts WHERE octet_length(first_name || last_name) > length(first_name || last_name)`,
    );
    expect(unicode).toBeGreaterThan(0);
    expect(await scalar<number>(`SELECT count(*) AS value FROM contacts WHERE last_name LIKE '%''%'`)).toBeGreaterThan(
      0,
    );
  });

  it('leaves controlled gaps in email and LinkedIn', async () => {
    const gaps = await firstRow<{ noEmail: number; noLinkedin: number; neither: number }>(
      `SELECT count(*) FILTER (WHERE email IS NULL) AS "noEmail",
              count(*) FILTER (WHERE linkedin_url IS NULL) AS "noLinkedin",
              count(*) FILTER (WHERE email IS NULL AND linkedin_url IS NULL) AS neither
       FROM contacts`,
    );
    expect(gaps.noEmail).toBeGreaterThan(0);
    expect(gaps.noLinkedin).toBeGreaterThan(0);
    expect(gaps.neither).toBeGreaterThan(0);
    expect(gaps.noEmail).toBeLessThan(100);
  });

  it('creates the demo user with a valid scrypt hash', async () => {
    const { hash } = await firstRow<{ hash: string }>('SELECT password_hash AS hash FROM users WHERE email = $1', [
      TEST_USER.email,
    ]);
    expect(hash).toMatch(/^scrypt\$/);
    expect(await verifyPassword(TEST_USER.password, hash)).toBe(true);
    expect(await verifyPassword('wrong-password-123', hash)).toBe(false);
  });
});
