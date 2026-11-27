import { z } from 'zod';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  PUBLIC_URL: z.url().default('http://localhost:3000'),
  ALLOWED_HOSTS: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  DATABASE_URL: z.string({ error: 'DATABASE_URL is required' }),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  ACCESS_TOKEN_TTL_SECONDS: positiveInt(3600),
  REFRESH_TOKEN_TTL_SECONDS: positiveInt(30 * 24 * 3600),
  AUTH_CODE_TTL_SECONDS: positiveInt(120),
  AUTH_REQUEST_TTL_SECONDS: positiveInt(600),
  EXPORT_TTL_SECONDS: positiveInt(900),

  RATE_LIMIT_MCP_PER_MINUTE: positiveInt(120),
  RATE_LIMIT_OAUTH_PER_MINUTE: positiveInt(60),
  RATE_LIMIT_LOGIN_PER_15_MINUTES: positiveInt(10),
  RATE_LIMIT_DOWNLOADS_PER_MINUTE: positiveInt(30),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  // Treat an empty value like PORT= as not set, so it falls back to the default.
  const parsed = envSchema.safeParse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const e = parsed.data;

  // Remove any trailing slash so URLs always compare the same way.
  const publicUrl = new URL(e.PUBLIC_URL);
  publicUrl.pathname = publicUrl.pathname.replace(/\/+$/, '');
  if (publicUrl.search || publicUrl.hash) {
    throw new Error('PUBLIC_URL must not contain a query string or fragment');
  }
  if (publicUrl.protocol !== 'https:' && !LOOPBACK_HOSTS.has(publicUrl.hostname)) {
    throw new Error('PUBLIC_URL must use https unless it points at localhost');
  }
  const issuer = publicUrl.href.replace(/\/$/, '');

  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    issuer,
    mcpUrl: new URL(`${issuer}/mcp`),
    allowedHosts: e.ALLOWED_HOSTS?.split(',')
      .map((h) => h.trim())
      .filter(Boolean),
    trustProxy: e.TRUST_PROXY,
    databaseUrl: e.DATABASE_URL,
    logLevel: e.LOG_LEVEL,
    oauth: {
      accessTokenTtlSeconds: e.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: e.REFRESH_TOKEN_TTL_SECONDS,
      authCodeTtlSeconds: e.AUTH_CODE_TTL_SECONDS,
      authRequestTtlSeconds: e.AUTH_REQUEST_TTL_SECONDS,
    },
    exportTtlSeconds: e.EXPORT_TTL_SECONDS,
    rateLimits: {
      mcpPerMinute: e.RATE_LIMIT_MCP_PER_MINUTE,
      oauthPerMinute: e.RATE_LIMIT_OAUTH_PER_MINUTE,
      loginPer15Minutes: e.RATE_LIMIT_LOGIN_PER_15_MINUTES,
      downloadsPerMinute: e.RATE_LIMIT_DOWNLOADS_PER_MINUTE,
    },
  };
}
