import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Config } from '../config.js';
import { withTransaction, type Db, type Queryable } from '../db/pool.js';
import type { Logger } from '../logger.js';
import { pageCsp, renderConsentPage, renderErrorPage } from './consentPage.js';
import { DUMMY_PASSWORD_HASH, randomToken, safeEqual, sha256, verifyPassword, verifyPkceS256 } from './crypto.js';
import { isLoopbackRedirectUri, redirectUriMatches, validateRedirectUri } from './redirectUris.js';
import { canonicalResource } from './resource.js';
import { parseScopeParam, type Scope } from './scopes.js';
import {
  consumeAuthorizationCode,
  findClient,
  findPendingAuthorization,
  findReusedRefreshTokenGrant,
  findUserByEmail,
  insertAuthorizationCode,
  insertClient,
  insertGrant,
  insertPendingAuthorization,
  insertToken,
  revokeGrant,
  rotateRefreshToken,
  takePendingAuthorization,
  type Grant,
  type OAuthClient,
} from './store.js';

export interface OAuthRouterDeps {
  config: Config;
  db: Db;
  logger: Logger;
  limiters: { oauth: RequestHandler; login: RequestHandler };
}

const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/;
const MAX_STATE_LENGTH = 500;

const INVALID_CLIENT: string = OAuthErrorCode.InvalidClient;

const oauthError = (code: OAuthErrorCode, message: string) => new OAuthError(code, message);

// Form and query parameters

/** Returns the first parameter that was sent more than once, if any. */
function duplicatedParam(source: unknown): string | undefined {
  if (typeof source !== 'object' || source === null) return undefined;
  return Object.entries(source).find(([, value]) => typeof value !== 'string')?.[0];
}

/** Reads one text parameter and treats an empty value as missing. */
function param(source: unknown, name: string): string | undefined {
  if (typeof source !== 'object' || source === null) return undefined;
  const value = (source as Record<string, unknown>)[name];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function withParams(redirectUri: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) query.append(key, value);
  // Keep the client's own query string and add ours after it.
  const url = new URL(redirectUri);
  url.search = url.search ? `${url.search}&${query.toString()}` : `?${query.toString()}`;
  return url.href;
}

// Responses

function sendPage(res: Response, status: number, html: string, formActionOrigin?: string): void {
  res
    .status(status)
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      // Use same-origin so browsers still send a real Origin header on the consent form.
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': pageCsp(formActionOrigin),
    })
    .send(html);
}

function redirectTo(res: Response, url: string): void {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).redirect(303, url);
}

function sendErrorPage(res: Response, status: number, title: string, message: string): void {
  sendPage(res, status, renderErrorPage(title, message));
}

const cors: RequestHandler = (req, res, next) => {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version',
    'Access-Control-Expose-Headers': 'WWW-Authenticate',
    'Access-Control-Max-Age': '600',
  });
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
};

function isBodyParserError(err: unknown): err is { status: number; type: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    typeof err.type === 'string' &&
    'status' in err &&
    typeof err.status === 'number' &&
    err.status < 500
  );
}

// Client registration

const clientMetadataSchema = z.object({
  client_name: z.string().trim().min(1).max(100).optional(),
  token_endpoint_auth_method: z
    .enum(['none', 'client_secret_basic', 'client_secret_post'])
    .default('client_secret_basic'),
  grant_types: z
    .array(z.enum(['authorization_code', 'refresh_token']))
    .min(1)
    .refine((types) => types.includes('authorization_code'), 'must include authorization_code')
    // Allow refresh tokens by default because MCP clients expect them.
    .default(['authorization_code', 'refresh_token']),
  response_types: z.array(z.literal('code')).min(1).default(['code']),
});

type AuthorizeCheck =
  | { ok: true; codeChallenge: string; scopes: Scope[]; resource: string }
  | { ok: false; error: OAuthErrorCode; description: string };

/** Checks the sign-in request parameters whose errors are sent back to the client. */
function checkAuthorizeRequest(query: unknown, mcpUrl: URL): AuthorizeCheck {
  const fail = (error: OAuthErrorCode, description: string): AuthorizeCheck => ({ ok: false, error, description });
  const duplicate = duplicatedParam(query);
  if (duplicate) return fail(OAuthErrorCode.InvalidRequest, `Parameter ${duplicate} must not be repeated`);
  if ((param(query, 'state')?.length ?? 0) > MAX_STATE_LENGTH) {
    return fail(OAuthErrorCode.InvalidRequest, 'state is too long');
  }
  const responseType = param(query, 'response_type');
  if (!responseType) return fail(OAuthErrorCode.InvalidRequest, 'response_type is required');
  if (responseType !== 'code')
    return fail(OAuthErrorCode.UnsupportedResponseType, 'Only response_type=code is supported');
  if (param(query, 'code_challenge_method') !== 'S256') {
    return fail(OAuthErrorCode.InvalidRequest, 'code_challenge_method must be S256');
  }
  const codeChallenge = param(query, 'code_challenge');
  if (!codeChallenge || !CODE_CHALLENGE.test(codeChallenge)) {
    return fail(OAuthErrorCode.InvalidRequest, 'code_challenge must be 43 to 128 base64url characters');
  }
  const scopes = parseScopeParam(param(query, 'scope'));
  if (!scopes) return fail(OAuthErrorCode.InvalidScope, 'Unknown scope requested');
  const resource = canonicalResource(param(query, 'resource'), mcpUrl);
  if (!resource) return fail(OAuthErrorCode.InvalidTarget, `resource must be ${mcpUrl.href}`);
  return { ok: true, codeChallenge, scopes, resource };
}

function redirectUrisError(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 10) {
    return 'redirect_uris must be an array of 1 to 10 URIs';
  }
  for (const uri of value) {
    if (typeof uri !== 'string') return 'redirect_uris must contain strings';
    const problem = validateRedirectUri(uri);
    if (problem) return `${problem}: ${uri}`;
  }
  return null;
}

// Router

export function createOAuthRouter({ config, db, logger, limiters }: OAuthRouterDeps): express.Router {
  const router = express.Router();
  const form = express.urlencoded({ extended: false, limit: '10kb' });
  const issuerOrigin = new URL(config.issuer).origin;
  const { oauth: ttl } = config;

  router.use(['/token', '/register'], cors);
  router.use(['/authorize', '/token', '/register'], limiters.oauth);

  const redirectWithError = (
    res: Response,
    redirectUri: string,
    error: OAuthErrorCode,
    description: string,
    state: string | undefined,
  ) => {
    redirectTo(res, withParams(redirectUri, { error, error_description: description, state, iss: config.issuer }));
  };

  router.post('/register', express.json({ limit: '10kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const body: unknown = req.body;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      res.status(400).json({ error: 'invalid_client_metadata', error_description: 'Body must be a JSON object' });
      return;
    }
    const redirectUris = (body as { redirect_uris?: unknown }).redirect_uris;
    const uriProblem = redirectUrisError(redirectUris);
    if (uriProblem) {
      res.status(400).json({ error: 'invalid_redirect_uri', error_description: uriProblem });
      return;
    }
    const parsed = clientMetadataSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const description = issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid client metadata';
      res.status(400).json({ error: 'invalid_client_metadata', error_description: description });
      return;
    }

    const meta = parsed.data;
    const clientId = randomToken('cl');
    const clientSecret = meta.token_endpoint_auth_method === 'none' ? undefined : randomToken('cs');
    const createdAt = await insertClient(db, {
      clientId,
      clientName: meta.client_name ?? null,
      redirectUris: redirectUris as string[],
      tokenEndpointAuthMethod: meta.token_endpoint_auth_method,
      clientSecretHash: clientSecret ? sha256(clientSecret) : null,
      grantTypes: [...new Set(meta.grant_types)],
    });
    logger.info({ clientId, authMethod: meta.token_endpoint_auth_method }, 'client registered');

    res.status(201).json({
      client_id: clientId,
      client_id_issued_at: Math.floor(createdAt.getTime() / 1000),
      ...(meta.client_name && { client_name: meta.client_name }),
      redirect_uris: redirectUris,
      grant_types: [...new Set(meta.grant_types)],
      response_types: ['code'],
      token_endpoint_auth_method: meta.token_endpoint_auth_method,
      ...(clientSecret && { client_secret: clientSecret, client_secret_expires_at: 0 }),
    });
  });

  router.get('/authorize', async (req, res) => {
    const query: unknown = req.query;
    const duplicate = duplicatedParam(query);
    const clientId = param(query, 'client_id');
    const redirectUri = param(query, 'redirect_uri');

    // Show errors on this page until the client and redirect URI are verified.
    if (!clientId || !redirectUri || duplicate === 'client_id' || duplicate === 'redirect_uri') {
      sendErrorPage(res, 400, 'Invalid request', 'The sign-in link is missing a valid client_id or redirect_uri.');
      return;
    }
    const client = await findClient(db, clientId);
    if (!client) {
      sendErrorPage(res, 400, 'Unknown application', 'This application is not registered with Acctelligence.');
      return;
    }
    if (!redirectUriMatches(client.redirectUris, redirectUri)) {
      sendErrorPage(res, 400, 'Invalid redirect address', 'The redirect_uri is not registered for this application.');
      return;
    }

    const rawState = param(query, 'state');
    const state = rawState && rawState.length <= MAX_STATE_LENGTH ? rawState : undefined;
    const check = checkAuthorizeRequest(query, config.mcpUrl);
    if (!check.ok) {
      redirectWithError(res, redirectUri, check.error, check.description, state);
      return;
    }
    const { codeChallenge, scopes, resource } = check;

    const requestId = randomToken('par');
    await insertPendingAuthorization(db, {
      id: requestId,
      clientId,
      redirectUri,
      codeChallenge,
      scopes,
      resource,
      state: state ?? null,
      ttlSeconds: ttl.authRequestTtlSeconds,
    });
    sendPage(
      res,
      200,
      renderConsentPage({
        requestId,
        clientName: client.clientName,
        redirectUri,
        loopback: isLoopbackRedirectUri(redirectUri),
        scopes,
      }),
      new URL(redirectUri).origin,
    );
  });

  router.post('/authorize', limiters.login, form, async (req, res) => {
    const origin = req.get('origin');
    if (origin !== undefined && origin !== issuerOrigin) {
      sendErrorPage(res, 403, 'Request blocked', 'This form can only be submitted from Acctelligence.');
      return;
    }
    const body: unknown = req.body;
    const requestId = param(body, 'request_id');
    if (duplicatedParam(body) || !requestId) {
      sendErrorPage(res, 400, 'Invalid request', 'The sign-in form was incomplete. Return to the app and start again.');
      return;
    }
    const expired = () => {
      sendErrorPage(
        res,
        400,
        'Sign-in request expired',
        'This request has expired or was already used. Return to the app and start again.',
      );
    };

    const pending = await findPendingAuthorization(db, requestId);
    if (!pending) {
      expired();
      return;
    }
    const decision = param(body, 'decision');

    if (decision === 'deny') {
      const taken = await takePendingAuthorization(db, requestId);
      if (!taken) {
        expired();
        return;
      }
      logger.info({ clientId: taken.clientId }, 'authorization denied');
      redirectWithError(
        res,
        taken.redirectUri,
        OAuthErrorCode.AccessDenied,
        'The user denied access',
        taken.state ?? undefined,
      );
      return;
    }
    if (decision !== 'approve') {
      sendErrorPage(res, 400, 'Invalid request', 'Choose Allow access or Deny.');
      return;
    }

    const scopes: Scope[] = parseScopeParam(pending.scopes.join(' ')) ?? [];
    const email = (param(body, 'email') ?? '').trim().toLowerCase();
    const user = email ? await findUserByEmail(db, email) : null;
    // Check a fake hash for unknown emails so the timing does not reveal which accounts exist.
    const passwordOk = await verifyPassword(param(body, 'password') ?? '', user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !passwordOk) {
      logger.info({ clientId: pending.clientId }, 'authorization sign-in failed');
      sendPage(
        res,
        200,
        renderConsentPage({
          requestId,
          clientName: pending.clientName,
          redirectUri: pending.redirectUri,
          loopback: isLoopbackRedirectUri(pending.redirectUri),
          scopes,
          email,
          error: 'Invalid email or password',
        }),
        new URL(pending.redirectUri).origin,
      );
      return;
    }

    const code = randomToken('ac');
    const approved = await withTransaction(db, async (tx) => {
      const taken = await takePendingAuthorization(tx, requestId);
      if (!taken) return null;
      const grantId = await insertGrant(tx, {
        clientId: taken.clientId,
        userId: user.id,
        scopes: taken.scopes,
        resource: taken.resource,
      });
      await insertAuthorizationCode(tx, {
        codeHash: sha256(code),
        grantId,
        redirectUri: taken.redirectUri,
        codeChallenge: taken.codeChallenge,
        ttlSeconds: ttl.authCodeTtlSeconds,
      });
      return taken;
    });
    if (!approved) {
      expired();
      return;
    }

    logger.info({ clientId: approved.clientId, userId: user.id }, 'authorization approved');
    redirectTo(res, withParams(approved.redirectUri, { code, state: approved.state ?? undefined, iss: config.issuer }));
  });

  async function authenticateClient(req: Request, body: unknown): Promise<OAuthClient> {
    const header = req.get('authorization');
    let basic: { id: string; secret: string } | undefined;
    if (header !== undefined) {
      basic = parseBasicAuth(header);
      if (!basic) throw oauthError(OAuthErrorCode.InvalidClient, 'Malformed Basic authorization header');
    }
    const bodyId = param(body, 'client_id');
    const bodySecret = param(body, 'client_secret');
    if (basic && bodySecret)
      throw oauthError(OAuthErrorCode.InvalidRequest, 'Use only one client authentication method');
    if (basic && bodyId && bodyId !== basic.id)
      throw oauthError(OAuthErrorCode.InvalidRequest, 'client_id does not match');

    const clientId = basic?.id ?? bodyId;
    if (!clientId) throw oauthError(OAuthErrorCode.InvalidClient, 'Client authentication is required');
    const client = await findClient(db, clientId);
    const secretMatches = (secret: string | undefined) =>
      secret !== undefined && client?.clientSecretHash != null && safeEqual(sha256(secret), client.clientSecretHash);

    const ok =
      client !== null &&
      (client.tokenEndpointAuthMethod === 'none'
        ? !basic && !bodySecret
        : client.tokenEndpointAuthMethod === 'client_secret_basic'
          ? secretMatches(basic?.secret)
          : !basic && secretMatches(bodySecret));
    if (!ok) throw oauthError(OAuthErrorCode.InvalidClient, 'Client authentication failed');
    return client;
  }

  async function issueTokens(tx: Queryable, client: OAuthClient, grant: Grant, scopes: readonly string[]) {
    const accessToken = randomToken('at');
    const refreshToken = client.grantTypes.includes('refresh_token') ? randomToken('rt') : undefined;
    await insertToken(tx, {
      tokenHash: sha256(accessToken),
      grantId: grant.id,
      kind: 'access',
      scopes: [...scopes],
      ttlSeconds: ttl.accessTokenTtlSeconds,
    });
    // A smaller scope here only affects this access token, not later refreshes.
    if (refreshToken) {
      await insertToken(tx, {
        tokenHash: sha256(refreshToken),
        grantId: grant.id,
        kind: 'refresh',
        scopes: grant.scopes,
        ttlSeconds: ttl.refreshTokenTtlSeconds,
      });
    }
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ttl.accessTokenTtlSeconds,
      ...(refreshToken && { refresh_token: refreshToken }),
      scope: scopes.join(' '),
    };
  }

  async function revokeForReplay(grantId: string, clientId: string, event: string) {
    await withTransaction(db, (tx) => revokeGrant(tx, grantId));
    logger.warn({ clientId, grantId }, event);
  }

  function requestedResource(body: unknown): string | undefined {
    const raw = param(body, 'resource');
    if (raw === undefined) return undefined;
    const resource = canonicalResource(raw, config.mcpUrl);
    if (!resource) throw oauthError(OAuthErrorCode.InvalidTarget, `resource must be ${config.mcpUrl.href}`);
    return resource;
  }

  async function exchangeCode(body: unknown, client: OAuthClient) {
    const code = param(body, 'code');
    const redirectUri = param(body, 'redirect_uri');
    const verifier = param(body, 'code_verifier');
    if (!code || !redirectUri || !verifier) {
      throw oauthError(OAuthErrorCode.InvalidRequest, 'code, redirect_uri and code_verifier are required');
    }
    const resource = requestedResource(body);

    const result = await consumeAuthorizationCode(db, sha256(code));
    if (result.status === 'replayed') {
      await revokeForReplay(result.grantId, client.clientId, 'authorization code replay detected, grant revoked');
      throw oauthError(OAuthErrorCode.InvalidGrant, 'Authorization code was already used');
    }
    if (result.status === 'invalid')
      throw oauthError(OAuthErrorCode.InvalidGrant, 'Invalid or expired authorization code');

    const { grant, redirectUri: expectedRedirect, codeChallenge } = result.code;
    if (grant.clientId !== client.clientId)
      throw oauthError(OAuthErrorCode.InvalidGrant, 'Code was issued to another client');
    if (redirectUri !== expectedRedirect) throw oauthError(OAuthErrorCode.InvalidGrant, 'redirect_uri does not match');
    if (!verifyPkceS256(verifier, codeChallenge))
      throw oauthError(OAuthErrorCode.InvalidGrant, 'PKCE verification failed');
    if (resource && resource !== grant.resource)
      throw oauthError(OAuthErrorCode.InvalidTarget, 'resource does not match');

    const tokens = await withTransaction(db, (tx) => issueTokens(tx, client, grant, grant.scopes));
    logger.info({ clientId: client.clientId, userId: grant.userId, grantType: 'authorization_code' }, 'token issued');
    return tokens;
  }

  async function refresh(body: unknown, client: OAuthClient) {
    const refreshToken = param(body, 'refresh_token');
    if (!client.grantTypes.includes('refresh_token')) {
      throw oauthError(OAuthErrorCode.UnauthorizedClient, 'Client is not registered for the refresh_token grant');
    }
    if (!refreshToken) throw oauthError(OAuthErrorCode.InvalidRequest, 'refresh_token is required');
    const scopeParam = param(body, 'scope');
    const resource = requestedResource(body);
    const tokenHash = sha256(refreshToken);

    // If a check fails the change is rolled back and the old token still works.
    const issued = await withTransaction(db, async (tx) => {
      const grant = await rotateRefreshToken(tx, tokenHash, client.clientId);
      if (!grant) return null;
      let scopes = grant.scopes;
      if (scopeParam !== undefined) {
        const requested = parseScopeParam(scopeParam);
        if (!requested?.every((scope) => grant.scopes.includes(scope))) {
          throw oauthError(OAuthErrorCode.InvalidScope, 'scope exceeds the original grant');
        }
        scopes = requested;
      }
      if (resource && resource !== grant.resource)
        throw oauthError(OAuthErrorCode.InvalidTarget, 'resource does not match');
      return { grant, tokens: await issueTokens(tx, client, grant, scopes) };
    });

    if (!issued) {
      const reusedGrant = await findReusedRefreshTokenGrant(db, tokenHash);
      if (reusedGrant)
        await revokeForReplay(reusedGrant, client.clientId, 'refresh token reuse detected, grant revoked');
      throw oauthError(OAuthErrorCode.InvalidGrant, 'Invalid, expired or revoked refresh token');
    }
    logger.info({ clientId: client.clientId, userId: issued.grant.userId, grantType: 'refresh_token' }, 'token issued');
    return issued.tokens;
  }

  router.post('/token', form, async (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' });
    const body: unknown = req.body ?? {};
    try {
      const duplicate = duplicatedParam(body);
      if (duplicate) throw oauthError(OAuthErrorCode.InvalidRequest, `Parameter ${duplicate} must not be repeated`);
      const client = await authenticateClient(req, body);
      const grantType = param(body, 'grant_type');
      if (grantType === 'authorization_code') res.json(await exchangeCode(body, client));
      else if (grantType === 'refresh_token') res.json(await refresh(body, client));
      else if (!grantType) throw oauthError(OAuthErrorCode.InvalidRequest, 'grant_type is required');
      else
        throw oauthError(
          OAuthErrorCode.UnsupportedGrantType,
          'Supported grant types: authorization_code, refresh_token',
        );
    } catch (err) {
      if (!(err instanceof OAuthError)) {
        next(err);
        return;
      }
      const unauthorized = err.code === INVALID_CLIENT;
      if (unauthorized && req.get('authorization') !== undefined) res.set('WWW-Authenticate', 'Basic realm="token"');
      res.status(unauthorized ? 401 : 400).json(err.toResponseObject());
    }
  });

  router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!isBodyParserError(err)) {
      next(err);
      return;
    }
    if (req.path === '/register') {
      res
        .status(err.status)
        .json({ error: 'invalid_client_metadata', error_description: 'Body must be JSON up to 10 KB' });
    } else if (req.path === '/token') {
      res.status(err.status).json({ error: 'invalid_request', error_description: 'Malformed request body' });
    } else {
      sendErrorPage(
        res,
        err.status,
        'Invalid request',
        'The form could not be read. Return to the app and start again.',
      );
    }
  });

  return router;
}

function parseBasicAuth(header: string): { id: string; secret: string } | undefined {
  const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})$/i.exec(header.trim());
  if (!match?.[1]) return undefined;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return undefined;
  // Both parts are URL encoded before they are joined, as the OAuth spec requires.
  const decode = (value: string) => decodeURIComponent(value.replace(/\+/g, ' '));
  try {
    const id = decode(decoded.slice(0, colon));
    return id ? { id, secret: decode(decoded.slice(colon + 1)) } : undefined;
  } catch {
    return undefined;
  }
}
