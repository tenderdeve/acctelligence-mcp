import { describe, expect, it } from 'vitest';
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
  verifyPkceS256,
} from '../../src/oauth/crypto.js';

// Example values from the PKCE spec.
const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

describe('verifyPkceS256', () => {
  it('accepts the RFC 7636 Appendix B vector', () => {
    expect(verifyPkceS256(RFC_VERIFIER, RFC_CHALLENGE)).toBe(true);
  });

  it('rejects a different verifier', () => {
    expect(verifyPkceS256(`${RFC_VERIFIER.slice(0, -1)}Y`, RFC_CHALLENGE)).toBe(false);
  });

  it('rejects verifiers outside the allowed length or alphabet', () => {
    expect(verifyPkceS256('a'.repeat(42), RFC_CHALLENGE)).toBe(false);
    expect(verifyPkceS256('a'.repeat(129), RFC_CHALLENGE)).toBe(false);
    expect(verifyPkceS256(`${RFC_VERIFIER.slice(0, -1)}+`, RFC_CHALLENGE)).toBe(false);
  });

  it('treats the challenge as S256 only, never plain', () => {
    expect(verifyPkceS256(RFC_VERIFIER, RFC_VERIFIER)).toBe(false);
  });
});

describe('tokens and hashing', () => {
  it('creates prefixed random tokens with 256 bits of entropy', () => {
    const token = randomToken('at');
    expect(token).toMatch(/^at_[A-Za-z0-9_-]{43}$/);
    expect(randomToken('at')).not.toBe(token);
  });

  it('hashes with sha256 hex', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('passwords', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hashPassword('correct horse battery');
    expect(stored).toMatch(/^scrypt\$131072\$8\$1\$/);
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('correct horse batterz', stored)).toBe(false);
  });

  it('rejects malformed stored hashes without throwing', async () => {
    for (const stored of ['', 'plain', 'scrypt$1$8$1$abc$def', 'bcrypt$131072$8$1$abc$def', 'scrypt$131072$8$1$$']) {
      expect(await verifyPassword('anything', stored)).toBe(false);
    }
  });

  it('ships a well-formed dummy hash that matches nothing obvious', async () => {
    expect(await verifyPassword('', DUMMY_PASSWORD_HASH)).toBe(false);
  });
});
