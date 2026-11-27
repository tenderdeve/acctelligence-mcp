import type { Queryable } from '../db/pool.js';

export type TokenEndpointAuthMethod = 'none' | 'client_secret_basic' | 'client_secret_post';
export type GrantType = 'authorization_code' | 'refresh_token';

export interface OAuthClient {
  clientId: string;
  clientName: string | null;
  redirectUris: string[];
  tokenEndpointAuthMethod: TokenEndpointAuthMethod;
  clientSecretHash: string | null;
  grantTypes: GrantType[];
}

export interface PendingAuthorization {
  id: string;
  clientId: string;
  clientName: string | null;
  redirectUri: string;
  codeChallenge: string;
  scopes: string[];
  resource: string;
  state: string | null;
}

export interface Grant {
  id: string;
  clientId: string;
  userId: string;
  scopes: string[];
  resource: string;
}

export interface RedeemedCode {
  grant: Grant;
  redirectUri: string;
  codeChallenge: string;
}

// Clients

interface ClientRow {
  client_id: string;
  client_name: string | null;
  redirect_uris: string[];
  token_endpoint_auth_method: TokenEndpointAuthMethod;
  client_secret_hash: string | null;
  grant_types: GrantType[];
}

export async function insertClient(db: Queryable, client: OAuthClient): Promise<Date> {
  const { rows } = await db.query<{ created_at: Date }>(
    `INSERT INTO oauth_clients (client_id, client_name, redirect_uris, token_endpoint_auth_method, client_secret_hash, grant_types)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at`,
    [
      client.clientId,
      client.clientName,
      client.redirectUris,
      client.tokenEndpointAuthMethod,
      client.clientSecretHash,
      client.grantTypes,
    ],
  );
  return rows[0]?.created_at ?? new Date();
}

export async function findClient(db: Queryable, clientId: string): Promise<OAuthClient | null> {
  const { rows } = await db.query<ClientRow>(
    `SELECT client_id, client_name, redirect_uris, token_endpoint_auth_method, client_secret_hash, grant_types
     FROM oauth_clients WHERE client_id = $1`,
    [clientId],
  );
  const row = rows[0];
  return row
    ? {
        clientId: row.client_id,
        clientName: row.client_name,
        redirectUris: row.redirect_uris,
        tokenEndpointAuthMethod: row.token_endpoint_auth_method,
        clientSecretHash: row.client_secret_hash,
        grantTypes: row.grant_types,
      }
    : null;
}

// Users

export async function findUserByEmail(
  db: Queryable,
  email: string,
): Promise<{ id: string; passwordHash: string } | null> {
  const { rows } = await db.query<{ id: string; password_hash: string }>(
    'SELECT id, password_hash FROM users WHERE email = $1',
    [email],
  );
  const row = rows[0];
  return row ? { id: row.id, passwordHash: row.password_hash } : null;
}

// Pending authorizations

interface PendingRow {
  id: string;
  client_id: string;
  client_name: string | null;
  redirect_uri: string;
  code_challenge: string;
  scopes: string[];
  resource: string;
  state: string | null;
}

const toPending = (row: PendingRow): PendingAuthorization => ({
  id: row.id,
  clientId: row.client_id,
  clientName: row.client_name,
  redirectUri: row.redirect_uri,
  codeChallenge: row.code_challenge,
  scopes: row.scopes,
  resource: row.resource,
  state: row.state,
});

export async function insertPendingAuthorization(
  db: Queryable,
  p: Omit<PendingAuthorization, 'clientName'> & { ttlSeconds: number },
): Promise<void> {
  await db.query(
    `INSERT INTO oauth_pending_authorizations (id, client_id, redirect_uri, code_challenge, scopes, resource, state, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8))`,
    [p.id, p.clientId, p.redirectUri, p.codeChallenge, p.scopes, p.resource, p.state, p.ttlSeconds],
  );
}

export async function findPendingAuthorization(db: Queryable, id: string): Promise<PendingAuthorization | null> {
  const { rows } = await db.query<PendingRow>(
    `SELECT p.id, p.client_id, c.client_name, p.redirect_uri, p.code_challenge, p.scopes, p.resource, p.state
     FROM oauth_pending_authorizations p JOIN oauth_clients c ON c.client_id = p.client_id
     WHERE p.id = $1 AND p.expires_at > now()`,
    [id],
  );
  const row = rows[0];
  return row ? toPending(row) : null;
}

/** Takes a pending sign-in request so it can only be used once. */
export async function takePendingAuthorization(db: Queryable, id: string): Promise<PendingAuthorization | null> {
  const { rows } = await db.query<PendingRow>(
    `WITH p AS (
       DELETE FROM oauth_pending_authorizations WHERE id = $1 AND expires_at > now()
       RETURNING id, client_id, redirect_uri, code_challenge, scopes, resource, state
     )
     SELECT p.*, c.client_name FROM p JOIN oauth_clients c ON c.client_id = p.client_id`,
    [id],
  );
  const row = rows[0];
  return row ? toPending(row) : null;
}

// Grants, codes and tokens

interface GrantRow {
  grant_id: string;
  client_id: string;
  user_id: string;
  grant_scopes: string[];
  resource: string;
}

const toGrant = (row: GrantRow): Grant => ({
  id: row.grant_id,
  clientId: row.client_id,
  userId: row.user_id,
  scopes: row.grant_scopes,
  resource: row.resource,
});

export async function insertGrant(db: Queryable, g: Omit<Grant, 'id'>): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO oauth_grants (client_id, user_id, scopes, resource) VALUES ($1, $2, $3, $4) RETURNING id',
    [g.clientId, g.userId, g.scopes, g.resource],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error('Grant insert returned no row');
  return id;
}

export async function insertAuthorizationCode(
  db: Queryable,
  c: { codeHash: string; grantId: string; redirectUri: string; codeChallenge: string; ttlSeconds: number },
): Promise<void> {
  await db.query(
    `INSERT INTO oauth_authorization_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [c.codeHash, c.grantId, c.redirectUri, c.codeChallenge, c.ttlSeconds],
  );
}

/** Marks a code as used. Returns 'replayed' if it was used before, so the caller can revoke the grant. */
export async function consumeAuthorizationCode(
  db: Queryable,
  codeHash: string,
): Promise<{ status: 'ok'; code: RedeemedCode } | { status: 'replayed'; grantId: string } | { status: 'invalid' }> {
  const { rows } = await db.query<GrantRow & { redirect_uri: string; code_challenge: string }>(
    `WITH c AS (
       UPDATE oauth_authorization_codes SET consumed_at = now()
       WHERE code_hash = $1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING grant_id, redirect_uri, code_challenge
     )
     SELECT c.grant_id, c.redirect_uri, c.code_challenge, g.client_id, g.user_id, g.scopes AS grant_scopes, g.resource
     FROM c JOIN oauth_grants g ON g.id = c.grant_id
     WHERE g.revoked_at IS NULL`,
    [codeHash],
  );
  const row = rows[0];
  if (row) {
    return {
      status: 'ok',
      code: { grant: toGrant(row), redirectUri: row.redirect_uri, codeChallenge: row.code_challenge },
    };
  }
  const used = await db.query<{ grant_id: string }>(
    'SELECT grant_id FROM oauth_authorization_codes WHERE code_hash = $1 AND consumed_at IS NOT NULL',
    [codeHash],
  );
  const grantId = used.rows[0]?.grant_id;
  return grantId ? { status: 'replayed', grantId } : { status: 'invalid' };
}

export async function insertToken(
  db: Queryable,
  t: { tokenHash: string; grantId: string; kind: 'access' | 'refresh'; scopes: string[]; ttlSeconds: number },
): Promise<void> {
  await db.query(
    `INSERT INTO oauth_tokens (token_hash, grant_id, kind, scopes, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [t.tokenHash, t.grantId, t.kind, t.scopes, t.ttlSeconds],
  );
}

/** Uses up a refresh token and returns its grant, or null if the token is not valid. */
export async function rotateRefreshToken(db: Queryable, tokenHash: string, clientId: string): Promise<Grant | null> {
  const { rows } = await db.query<GrantRow>(
    `WITH t AS (
       UPDATE oauth_tokens SET revoked_at = now()
       WHERE token_hash = $1 AND kind = 'refresh' AND revoked_at IS NULL AND expires_at > now()
         AND grant_id IN (SELECT id FROM oauth_grants WHERE client_id = $2 AND revoked_at IS NULL)
       RETURNING grant_id
     )
     SELECT t.grant_id, g.client_id, g.user_id, g.scopes AS grant_scopes, g.resource
     FROM t JOIN oauth_grants g ON g.id = t.grant_id`,
    [tokenHash, clientId],
  );
  const row = rows[0];
  return row ? toGrant(row) : null;
}

/** Finds the grant of a refresh token that was already used, which means it is being reused. */
export async function findReusedRefreshTokenGrant(db: Queryable, tokenHash: string): Promise<string | null> {
  const { rows } = await db.query<{ grant_id: string }>(
    `SELECT t.grant_id FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
     WHERE t.token_hash = $1 AND t.kind = 'refresh' AND t.revoked_at IS NOT NULL AND g.revoked_at IS NULL`,
    [tokenHash],
  );
  return rows[0]?.grant_id ?? null;
}

/** Revokes a grant and all of its tokens. Call this inside a transaction. */
export async function revokeGrant(db: Queryable, grantId: string): Promise<void> {
  await db.query('UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [grantId]);
  await db.query('UPDATE oauth_tokens SET revoked_at = now() WHERE grant_id = $1 AND revoked_at IS NULL', [grantId]);
}
