import type { Queryable } from '../db/pool.js';

interface PurgeRow {
  exports: number;
  pending_authorizations: number;
  authorization_codes: number;
  tokens: number;
}

/** Deletes expired rows but keeps used codes and tokens until expiry so reuse is still caught. */
export async function purgeExpired(db: Queryable): Promise<Record<string, number>> {
  const { rows } = await db.query<PurgeRow>(
    `WITH e AS (DELETE FROM exports WHERE expires_at <= now() RETURNING 1),
          p AS (DELETE FROM oauth_pending_authorizations WHERE expires_at <= now() RETURNING 1),
          c AS (DELETE FROM oauth_authorization_codes WHERE expires_at <= now() RETURNING 1),
          t AS (DELETE FROM oauth_tokens WHERE expires_at <= now() RETURNING 1)
     SELECT (SELECT count(*) FROM e) AS exports,
            (SELECT count(*) FROM p) AS pending_authorizations,
            (SELECT count(*) FROM c) AS authorization_codes,
            (SELECT count(*) FROM t) AS tokens`,
  );
  const r = rows[0];
  return {
    exports: r?.exports ?? 0,
    pendingAuthorizations: r?.pending_authorizations ?? 0,
    authorizationCodes: r?.authorization_codes ?? 0,
    tokens: r?.tokens ?? 0,
  };
}
