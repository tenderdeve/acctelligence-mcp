import { describe, expect, it } from 'vitest';
import { redirectUriMatches, validateRedirectUri } from '../../src/oauth/redirectUris.js';

describe('validateRedirectUri', () => {
  it.each([
    'https://app.example.com/callback',
    'https://app.example.com/callback?tenant=1',
    'http://localhost:3000/callback',
    'http://127.0.0.1:6274/oauth/callback',
    'http://[::1]:8080/cb',
    'http://localhost/cb',
  ])('accepts %s', (uri) => {
    expect(validateRedirectUri(uri)).toBeNull();
  });

  it.each([
    'http://app.example.com/callback',
    'http://192.168.1.10/cb',
    'cursor://oauth/callback',
    'javascript:alert(1)',
    'https://app.example.com/cb#frag',
    'https://app.example.com/cb#',
    'https://user:pass@app.example.com/cb',
    '/relative/callback',
    'not a url',
    `https://app.example.com/${'a'.repeat(2000)}`,
  ])('rejects %s', (uri) => {
    expect(validateRedirectUri(uri)).toEqual(expect.any(String));
  });
});

describe('redirectUriMatches', () => {
  const registered = ['https://app.example.com/callback', 'http://127.0.0.1:3000/callback', 'http://localhost/cb'];

  it('matches registered URIs exactly', () => {
    expect(redirectUriMatches(registered, 'https://app.example.com/callback')).toBe(true);
  });

  it('rejects any variation of an https URI', () => {
    for (const uri of [
      'https://app.example.com/callback/',
      'https://app.example.com/Callback',
      'https://APP.example.com/callback',
      'https://app.example.com:443/callback',
      'https://app.example.com/callback?x=1',
      'https://app.example.com:8443/callback',
    ]) {
      expect(redirectUriMatches(registered, uri)).toBe(false);
    }
  });

  it('ignores only the port for loopback http URIs', () => {
    expect(redirectUriMatches(registered, 'http://127.0.0.1:51234/callback')).toBe(true);
    expect(redirectUriMatches(registered, 'http://127.0.0.1/callback')).toBe(true);
    expect(redirectUriMatches(registered, 'http://localhost:9999/cb')).toBe(true);
  });

  it('still requires the loopback host and path to match', () => {
    expect(redirectUriMatches(registered, 'http://localhost:3000/callback')).toBe(false);
    expect(redirectUriMatches(registered, 'http://127.0.0.1:3000/other')).toBe(false);
    expect(redirectUriMatches(registered, 'http://127.0.0.1:3000/callback?x=1')).toBe(false);
    expect(redirectUriMatches(registered, 'http://127.0.0.1:3000/callback#x')).toBe(false);
  });
});
