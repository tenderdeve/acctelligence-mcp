import express from 'express';
import {
  getOAuthProtectedResourceMetadataUrl,
  hostHeaderValidation,
  mcpAuthMetadataRouter,
  requireBearerAuth,
} from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Config } from './config.js';
import type { Db } from './db/pool.js';
import type { Logger } from './logger.js';
import { openCors } from './http/cors.js';
import { downloadHandler } from './http/downloads.js';
import { errorHandler, mcpParseErrorHandler, notFoundHandler } from './http/errorHandler.js';
import { createRateLimiters } from './http/rateLimit.js';
import { requestLog, requestLogger } from './http/requestLogger.js';
import { createMcpServer } from './mcp/server.js';
import { authorizationServerMetadata } from './oauth/metadata.js';
import { createOAuthRouter } from './oauth/router.js';
import { SCOPES } from './oauth/scopes.js';
import { createTokenVerifier } from './oauth/verifier.js';

/** Largest request body accepted on /mcp. */
const MCP_MAX_BODY_BYTES = 1024 * 1024;

export interface AppDeps {
  config: Config;
  db: Db;
  logger: Logger;
}

export function createApp(deps: AppDeps): { app: express.Express; close(): Promise<void> } {
  const { config, db, logger } = deps;
  const limiters = createRateLimiters(config, logger);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(requestLogger(logger));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(
    hostHeaderValidation([
      new URL(config.issuer).hostname,
      ...(config.allowedHosts ?? []),
      'localhost',
      '127.0.0.1',
      '[::1]',
    ]),
  );

  app.get('/healthz', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch (err) {
      requestLog(res, logger).error({ err }, 'health check failed');
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.use(
    mcpAuthMetadataRouter({
      oauthMetadata: authorizationServerMetadata(config),
      resourceServerUrl: config.mcpUrl,
      scopesSupported: [...SCOPES],
      resourceName: 'Acctelligence',
    }),
  );
  app.use(createOAuthRouter({ config, db, logger, limiters: { oauth: limiters.oauth, login: limiters.login } }));

  const mcpHandler = createMcpHandler(() => createMcpServer({ db, logger, config }), {
    onerror: (err) => {
      logger.error({ err }, 'MCP request failed inside the handler');
    },
  });
  const node = toNodeHandler(mcpHandler, {
    maxRequestBodySize: MCP_MAX_BODY_BYTES,
    onerror: (err) => {
      logger.error({ err }, 'MCP request failed in the HTTP adapter');
    },
  });
  app.all(
    '/mcp',
    openCors({
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: [
        'Authorization',
        'Content-Type',
        'Accept',
        'Mcp-Protocol-Version',
        'Mcp-Session-Id',
        'Last-Event-ID',
      ],
      exposeHeaders: ['WWW-Authenticate', 'Mcp-Session-Id', 'Mcp-Protocol-Version', 'Retry-After'],
    }),
    limiters.mcpIp,
    express.json({ limit: MCP_MAX_BODY_BYTES }),
    requireBearerAuth({
      verifier: createTokenVerifier(db, logger),
      resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(config.mcpUrl),
      expectedResource: config.mcpUrl,
    }),
    limiters.mcpUser,
    (req, res) => void node(req, res, req.body),
  );
  app.use('/mcp', mcpParseErrorHandler);

  app.get('/exports/:token', limiters.downloads, downloadHandler(db));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return { app, close: () => mcpHandler.close() };
}
