const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const LOOPBACK_PORT = /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])):\d+(?=[/?]|$)/;
const MAX_LENGTH = 2000;

/** Returns why a redirect URI is not allowed, or null if it is allowed. */
export function validateRedirectUri(uri: string): string | null {
  if (uri.length > MAX_LENGTH) return 'Redirect URI is too long';
  if (uri.includes('#')) return 'Redirect URI must not contain a fragment';
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return 'Redirect URI must be an absolute URL';
  }
  if (url.username || url.password) return 'Redirect URI must not contain credentials';
  if (url.protocol === 'https:') return url.hostname ? null : 'Redirect URI must have a host';
  if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return null;
  return 'Redirect URI must use https, or http on localhost, 127.0.0.1 or [::1]';
}

export function isLoopbackRedirectUri(uri: string): boolean {
  try {
    const url = new URL(uri);
    return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

const withoutLoopbackPort = (uri: string) => uri.replace(LOOPBACK_PORT, '$1');

/** Redirect URIs must match exactly, but local loopback URIs may use any port. */
export function redirectUriMatches(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  if (validateRedirectUri(requested) !== null || !isLoopbackRedirectUri(requested)) return false;
  const target = withoutLoopbackPort(requested);
  return registered.some((uri) => isLoopbackRedirectUri(uri) && withoutLoopbackPort(uri) === target);
}
