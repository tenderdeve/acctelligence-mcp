import type { Server } from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db/pool.js';
import { createLogger } from './logger.js';
import { purgeExpired } from './services/cleanup.js';

const PURGE_INTERVAL_MS = 10 * 60_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.logLevel, config.env !== 'production' && process.stdout.isTTY);

  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'unhandled rejection');
    process.exit(1);
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'uncaught exception');
    process.exit(1);
  });

  const db = createPool(config.databaseUrl);
  // Log database connection errors so they do not crash the server.
  db.on('error', (err) => {
    logger.warn({ err }, 'idle database connection failed');
  });
  const { rows } = await db.query<{ name: string | null }>(
    "SELECT to_regclass('public.schema_migrations')::text AS name",
  );
  if (!rows[0]?.name) {
    logger.fatal('Database schema is missing; run "npm run setup" first');
    await db.end();
    process.exit(1);
  }

  const http = createApp({ config, db, logger });
  const server = await new Promise<Server>((resolve, reject) => {
    const s = http.app.listen(config.port, config.host, (err) => {
      if (err) reject(err);
      else resolve(s);
    });
  });
  logger.info({ host: config.host, port: config.port, mcpUrl: config.mcpUrl.href }, 'listening');

  const purge = setInterval(() => {
    purgeExpired(db).then(
      (deleted) => {
        logger.info({ deleted }, 'purged expired records');
      },
      (err: unknown) => {
        logger.error({ err }, 'purge failed');
      },
    );
  }, PURGE_INTERVAL_MS);
  purge.unref();

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    clearInterval(purge);

    // Stop taking new connections and let running requests finish before closing.
    const closed = new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
    const closeIdle = setInterval(() => {
      server.closeIdleConnections();
    }, 100);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        logger.warn('connections still open after timeout, closing them');
        resolve();
      }, SHUTDOWN_TIMEOUT_MS).unref();
    });
    await Promise.race([closed, timeout]);
    clearInterval(closeIdle);
    clearTimeout(timer);
    await http.close();
    server.closeAllConnections();
    await db.end();
    logger.info('stopped');
    process.exit(0);
  };
  process.on('SIGINT', (signal) => void shutdown(signal));
  process.on('SIGTERM', (signal) => void shutdown(signal));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
