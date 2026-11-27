import type { Request, RequestHandler, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Config } from '../config.js';
import type { Logger } from '../logger.js';
import { pageCsp, renderErrorPage } from '../oauth/consentPage.js';
import { requestLog } from './requestLogger.js';

export interface RateLimiters {
  /** Limit per IP for /authorize, /token and /register. */
  oauth: RequestHandler;
  /** Limit per IP for sign-in attempts. */
  login: RequestHandler;
  /** Limit per IP for /mcp before sign-in is checked. */
  mcpIp: RequestHandler;
  /** Limit per signed in user for /mcp. */
  mcpUser: RequestHandler;
  /** Limit per IP for CSV downloads. */
  downloads: RequestHandler;
}

const MINUTE = 60_000;

type BodyFor = (message: string) => unknown;

const oauthBody: BodyFor = (message) => ({ error: 'temporarily_unavailable', error_description: message });
const plainBody: BodyFor = (message) => ({ error: message });
const jsonRpcBody: BodyFor = (message) => ({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });

/** The sign-in page is shown in a browser, so its limit error is an HTML page. */
const isAuthorizePage = (req: Request) => new URL(req.originalUrl, 'http://localhost').pathname === '/authorize';

const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? '');

function userKey(req: Request): string {
  const userId = req.auth?.extra?.userId;
  return typeof userId === 'string' ? `user:${userId}` : ipKey(req);
}

function limiter(
  logger: Logger,
  name: string,
  opts: { windowMs: number; limit: number; key: 'ip' | 'user'; body: BodyFor; page?: (req: Request) => boolean },
): RequestHandler {
  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: opts.key === 'user' ? userKey : ipKey,
    handler: (req: Request, res: Response) => {
      requestLog(res, logger).warn({ limiter: name, keyType: opts.key }, 'rate limit exceeded');
      const retryAfter = String(res.getHeader('Retry-After') ?? Math.ceil(opts.windowMs / 1000));
      const message = `Rate limit exceeded. Retry after ${retryAfter} seconds.`;
      if (opts.page?.(req)) {
        // Same headers as the other OAuth error pages.
        res
          .status(429)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'same-origin',
            'Content-Security-Policy': pageCsp(),
          })
          .send(renderErrorPage('Too many requests', message));
        return;
      }
      res.status(429).json(opts.body(message));
    },
  });
}

export function createRateLimiters(config: Config, logger: Logger): RateLimiters {
  const { rateLimits } = config;
  return {
    oauth: limiter(logger, 'oauth', {
      windowMs: MINUTE,
      limit: rateLimits.oauthPerMinute,
      key: 'ip',
      body: oauthBody,
      page: isAuthorizePage,
    }),
    login: limiter(logger, 'login', {
      windowMs: 15 * MINUTE,
      limit: rateLimits.loginPer15Minutes,
      key: 'ip',
      body: oauthBody,
      page: () => true,
    }),
    mcpIp: limiter(logger, 'mcp-ip', {
      windowMs: MINUTE,
      limit: rateLimits.mcpPerMinute * 4,
      key: 'ip',
      body: jsonRpcBody,
    }),
    mcpUser: limiter(logger, 'mcp-user', {
      windowMs: MINUTE,
      limit: rateLimits.mcpPerMinute,
      key: 'user',
      body: jsonRpcBody,
    }),
    downloads: limiter(logger, 'downloads', {
      windowMs: MINUTE,
      limit: rateLimits.downloadsPerMinute,
      key: 'ip',
      body: plainBody,
    }),
  };
}
