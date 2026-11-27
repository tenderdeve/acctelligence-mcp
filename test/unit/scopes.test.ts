import { describe, expect, it } from 'vitest';
import { parseScopeParam, SCOPE_DESCRIPTIONS, SCOPES } from '../../src/oauth/scopes.js';

describe('parseScopeParam', () => {
  it('grants every scope when none is requested', () => {
    expect(parseScopeParam(undefined)).toEqual([...SCOPES]);
    expect(parseScopeParam('')).toEqual([...SCOPES]);
  });

  it('parses a space-delimited list into canonical order without duplicates', () => {
    expect(parseScopeParam('contacts:export accounts:read accounts:read')).toEqual([
      'accounts:read',
      'contacts:export',
    ]);
    expect(parseScopeParam('contacts:enrich')).toEqual(['contacts:enrich']);
  });

  it('rejects the whole value when any scope is unknown', () => {
    expect(parseScopeParam('accounts:read admin')).toBeNull();
    expect(parseScopeParam('ACCOUNTS:READ')).toBeNull();
    expect(parseScopeParam('accounts:read,contacts:enrich')).toBeNull();
  });

  it('describes every scope', () => {
    for (const scope of SCOPES) expect(SCOPE_DESCRIPTIONS[scope]).toBeTruthy();
  });
});
