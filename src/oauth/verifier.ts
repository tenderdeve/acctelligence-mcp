import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server';
import type { Queryable } from '../db/pool.js';
import type { Logger } from '../logger.js';
import { sha256 } from './crypto.js';

interface AccessTokenRow {
  client_id: string;
  user_id: string;
  scopes: string[];
  resource: string;
  expires_at: Date;
}

/** Checks bearer tokens and logs unexpected errors, which would otherwise go unlogged. */
export function createTokenVerifier(db: Queryable, logger: Logger): OAuthTokenVerifier {
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      let rows: AccessTokenRow[];
      try {
        ({ rows } = await db.query<AccessTokenRow>(
          `SELECT g.client_id, g.user_id, t.scopes, g.resource, t.expires_at
           FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
           WHERE t.token_hash = $1 AND t.kind = 'access' AND t.revoked_at IS NULL
             AND g.revoked_at IS NULL AND t.expires_at > now()`,
          [sha256(token)],
        ));
      } catch (err) {
        logger.error({ err }, 'access token verification failed');
        throw err;
      }
      const row = rows[0];
      if (!row) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid or expired access token');
      return {
        token,
        clientId: row.client_id,
        scopes: row.scopes,
        expiresAt: Math.floor(row.expires_at.getTime() / 1000),
        resource: new URL(row.resource),
        extra: { userId: row.user_id },
      };
    },
  };
}
