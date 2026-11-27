import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';

const DATABASE_URL = 'postgres://localhost/example';

const load = (env: Record<string, string> = {}) => loadConfig({ DATABASE_URL, ...env });

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = load();
    expect(config).toMatchObject({
      env: 'development',
      host: '127.0.0.1',
      port: 3000,
      issuer: 'http://localhost:3000',
      allowedHosts: undefined,
      trustProxy: 0,
      databaseUrl: DATABASE_URL,
      logLevel: 'info',
      oauth: {
        accessTokenTtlSeconds: 3600,
        refreshTokenTtlSeconds: 30 * 24 * 3600,
        authCodeTtlSeconds: 120,
        authRequestTtlSeconds: 600,
      },
      exportTtlSeconds: 900,
      rateLimits: { mcpPerMinute: 120, oauthPerMinute: 60, loginPer15Minutes: 10, downloadsPerMinute: 30 },
    });
    expect(config.mcpUrl.href).toBe('http://localhost:3000/mcp');
  });

  it('coerces numbers and splits ALLOWED_HOSTS', () => {
    const config = load({ PORT: '8080', RATE_LIMIT_MCP_PER_MINUTE: '5', ALLOWED_HOSTS: ' a.example , ,b.example' });
    expect(config.port).toBe(8080);
    expect(config.rateLimits.mcpPerMinute).toBe(5);
    expect(config.allowedHosts).toEqual(['a.example', 'b.example']);
  });

  it.each(['http://localhost:3000', 'http://127.0.0.1:8080', 'http://[::1]:3000'])('allows http for %s', (url) => {
    expect(() => load({ PUBLIC_URL: url })).not.toThrow();
  });

  it.each(['http://mcp.example.com', 'http://10.0.0.5:3000'])('requires https for %s', (url) => {
    expect(() => load({ PUBLIC_URL: url })).toThrow('PUBLIC_URL must use https unless it points at localhost');
  });

  it('strips trailing slashes from the issuer and builds the MCP URL under it', () => {
    expect(load({ PUBLIC_URL: 'https://mcp.example.com/' }).issuer).toBe('https://mcp.example.com');
    const config = load({ PUBLIC_URL: 'https://mcp.example.com/base//' });
    expect(config.issuer).toBe('https://mcp.example.com/base');
    expect(config.mcpUrl.href).toBe('https://mcp.example.com/base/mcp');
  });

  it.each(['https://mcp.example.com/?a=1', 'https://mcp.example.com/#frag'])('rejects %s', (url) => {
    expect(() => load({ PUBLIC_URL: url })).toThrow('PUBLIC_URL must not contain a query string or fragment');
  });

  it('rejects invalid values with the offending variable named', () => {
    expect(() => load({ PORT: '70000' })).toThrow(/Invalid environment configuration:\n\s+PORT:/);
    expect(() => load({ LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL:/);
    expect(() => load({ RATE_LIMIT_MCP_PER_MINUTE: '0' })).toThrow(/RATE_LIMIT_MCP_PER_MINUTE:/);
  });

  it('treats empty values as unset', () => {
    const config = load({ PORT: '', TRUST_PROXY: '', HOST: '', RATE_LIMIT_MCP_PER_MINUTE: '' });
    expect(config.port).toBe(3000);
    expect(config.trustProxy).toBe(0);
    expect(config.host).toBe('127.0.0.1');
    expect(config.rateLimits.mcpPerMinute).toBe(120);
  });

  it('reports a missing DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(/Invalid environment configuration:\n\s+DATABASE_URL:/);
    expect(() => loadConfig({ DATABASE_URL: '' })).toThrow('DATABASE_URL: DATABASE_URL is required');
  });
});
