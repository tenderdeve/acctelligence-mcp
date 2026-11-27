import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import type { Logger } from '../logger.js';

declare module 'express-serve-static-core' {
  interface Locals {
    log?: Logger;
  }
}

const REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** Request path without the query string and with secret tokens hidden. */
export function safePath(originalUrl: string): string {
  const path = originalUrl.split('?', 1)[0] ?? '';
  return path.replace(/^\/exports\/[^/]+/, '/exports/:token').slice(0, 200);
}

/** Logger for the current request, or the fallback logger outside a request. */
export function requestLog(res: Response, fallback: Logger): Logger {
  return res.locals.log ?? fallback;
}

/** Gives each request an id and logs one line when it finishes. */
export function requestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    const log = logger.child({ requestId });
    res.locals.log = log;
    res.setHeader('X-Request-Id', requestId);

    const start = process.hrtime.bigint();
    res.on('close', () => {
      const userId = req.auth?.extra?.userId;
      log.info(
        {
          method: req.method,
          path: safePath(req.originalUrl),
          status: res.statusCode,
          durationMs: Math.round(Number(process.hrtime.bigint() - start) / 1e6),
          ...(typeof userId === 'string' && { userId }),
          ...(!res.writableFinished && { aborted: true }),
        },
        'request',
      );
    });
    next();
  };
}
