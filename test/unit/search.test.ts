import { describe, expect, it } from 'vitest';
import { normaliseQuery } from '../../src/services/companies.js';
import { COUNTRY_ALIASES, resolveCountry } from '../../src/services/countries.js';
import type { Queryable } from '../../src/db/pool.js';

describe('normaliseQuery', () => {
  it('lower-cases the query', () => {
    expect(normaliseQuery('Machine LEARNING')).toBe('machine learning');
  });

  it('strips generic nouns that describe what is being searched for', () => {
    expect(normaliseQuery('AI companies')).toBe('ai');
    expect(normaliseQuery('fintech startups in Australia')).toBe('fintech in australia');
    expect(normaliseQuery('Acme Pty Ltd')).toBe('acme');
  });

  it('strips generic nouns even with surrounding punctuation', () => {
    expect(normaliseQuery('cyber firms, Inc.')).toBe('cyber');
  });

  it('keeps words that only contain a generic noun', () => {
    expect(normaliseQuery('incubator corporate')).toBe('incubator corporate');
  });

  it('splits words joined by hyphens, underscores or slashes', () => {
    expect(normaliseQuery('machine-learning')).toBe('machine learning');
    expect(normaliseQuery('Machine_Learning startups')).toBe('machine learning');
    expect(normaliseQuery('B2B/SaaS')).toBe('b2b saas');
    expect(normaliseQuery('ai--powered')).toBe('ai powered');
  });

  it('keeps hyphens that do not join two words', () => {
    expect(normaliseQuery('-crypto')).toBe('-crypto');
    expect(normaliseQuery('"climate tech" -oil')).toBe('"climate tech" -oil');
  });

  it('collapses whitespace', () => {
    expect(normaliseQuery('  climate \t tech\n')).toBe('climate tech');
  });

  it('returns an empty string for empty or generic-only queries', () => {
    expect(normaliseQuery('')).toBe('');
    expect(normaliseQuery('   ')).toBe('');
    expect(normaliseQuery('Companies')).toBe('');
    expect(normaliseQuery('Business Organisation LLC')).toBe('');
  });
});

describe('COUNTRY_ALIASES', () => {
  it('maps common names to ISO codes', () => {
    expect(COUNTRY_ALIASES).toEqual({ UK: 'GB', USA: 'US', 'UNITED STATES OF AMERICA': 'US' });
  });

  it('uses upper-case keys only', () => {
    for (const key of Object.keys(COUNTRY_ALIASES)) expect(key).toBe(key.toUpperCase());
  });

  it.each([
    ['uk', 'GB'],
    [' Usa ', 'US'],
    ['United States of America', 'US'],
    ['Australia', 'Australia'],
  ])('resolveCountry looks up %j as %j', async (input, lookup) => {
    const params: unknown[] = [];
    const db = {
      query: (_sql: string, values: unknown[]) => {
        params.push(values[0]);
        return Promise.resolve({ rows: [{ code: 'XX', name: 'Matched' }] });
      },
    } as unknown as Queryable;
    await expect(resolveCountry(db, input)).resolves.toEqual({ code: 'XX', name: 'Matched' });
    expect(params).toEqual([lookup]);
  });
});
