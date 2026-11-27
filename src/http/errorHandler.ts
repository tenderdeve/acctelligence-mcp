import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from '../logger.js';
import { requestLog } from './requestLogger.js';

interface HttpLikeError {
  status?: unknown;
  statusCode?: unknown;
  type?: unknown;
  message?: unknown;
}

function statusOf(err: unknown): number {
  const e = (err ?? {}) as HttpLikeError;
  const status = typeof e.status === 'number' ? e.status : e.statusCode;
  return typeof status === 'number' && status >= 400 && status <= 599 ? status : 500;
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Not found' });
};

/** Sends a JSON-RPC parse error when /mcp gets a body that is not valid JSON. */
export const mcpParseErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if ((err as HttpLikeError).type !== 'entity.parse.failed') {
    next(err);
    return;
  }
  res.status(400).json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null });
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, _req, res, next) => {
    const status = statusOf(err);
    if (status >= 500) requestLog(res, logger).error({ err }, 'unhandled error');
    if (res.headersSent) {
      next(err);
      return;
    }
    const message = (err as HttpLikeError).message;
    res.status(status).json({ error: status < 500 && typeof message === 'string' ? message : 'Internal server error' });
  };
}
