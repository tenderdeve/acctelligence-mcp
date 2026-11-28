# API reference

The server exposes one MCP endpoint and the OAuth 2.1 endpoints that issue tokens for it. MCP clients discover
everything below on their own (`tools/list`, protected resource metadata, authorization server metadata); this page
is for people.

- [MCP tools](#mcp-tools)
- [Errors](#errors)
- [HTTP endpoints](#http-endpoints)
- [Scopes](#scopes)
- [Rate limits](#rate-limits)

## MCP tools

Endpoint: `POST /mcp` (Streamable HTTP). Every request needs `Authorization: Bearer <access token>`.
Both protocol generations are served from the same endpoint: 2026-07-28 clients (`server/discover`) and clients on
2025-11-25 or earlier (`initialize`). The server is stateless, so `GET` and `DELETE /mcp` answer `405`.

Every successful result carries `structuredContent` (validated against the tool's `outputSchema`) and the same JSON
as a text block for clients that ignore structured output.

### search_companies

Find companies by keywords and/or country. Scope: `accounts:read`. Read-only.

| Input     | Type                     | Notes                                                                                                              |
| --------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `query`   | string, optional, ≤ 200  | Matched against name, industry, tags and description. Generic words such as "companies" or "startups" are ignored. |
| `country` | string, optional, 2–60   | Country name or ISO 3166-1 alpha-2 code, case-insensitive (`Australia`, `AU`, `uk`).                               |
| `limit`   | integer 1–50, default 10 |                                                                                                                    |

All remaining terms must match; if nothing matches, any term may match. Results are ranked by relevance, then
headcount. Without a query the largest companies come first.

```json
{ "query": "AI companies", "country": "Australia", "limit": 10 }
```

```json
{
  "results": [
    {
      "id": "cmp_71",
      "name": "Harbourline Neural",
      "industry": "Artificial Intelligence",
      "employees": 7453,
      "country": "Australia"
    }
  ],
  "total": 5
}
```

### get_company

Full profile of one company. Scope: `accounts:read`. Read-only.

| Input       | Type                           |
| ----------- | ------------------------------ |
| `companyId` | string matching `^cmp_[0-9]+$` |

Output: `id`, `name`, `website`, `domain`, `industry`, `employees`, `country`, `countryCode`, `city`,
`foundedYear` (null when unknown), `description`, `tags`, `contactCount`.

### search_contacts

People at a company and/or with a job title. Scope: `accounts:read`. Read-only.

| Input       | Type                             | Notes                                                    |
| ----------- | -------------------------------- | -------------------------------------------------------- |
| `companyId` | string, optional, `^cmp_[0-9]+$` | Unknown ids return `NOT_FOUND`.                          |
| `jobTitle`  | string, optional, 1–100          | Case-insensitive substring; `%` and `_` match literally. |
| `limit`     | integer 1–100, default 25        |                                                          |

Output: `contacts` (`id`, `name`, `title`, `department`, `seniority`, `companyId`, `companyName`) and `total`.
Results are ordered by seniority, then name. Emails and LinkedIn URLs are never returned here.

### enrich_contact

Reveal a contact's work email and LinkedIn URL. Scope: `contacts:enrich`. Idempotent.

| Input       | Type                           |
| ----------- | ------------------------------ |
| `contactId` | string matching `^cnt_[0-9]+$` |

```json
{
  "contactId": "cnt_367",
  "email": "minh.lee@harbourlineneural.com.au",
  "linkedin": "https://www.linkedin.com/in/minh-lee-6c17",
  "enrichedAt": "2026-11-27T03:56:37.650Z"
}
```

`email` and `linkedin` are `null` when the platform has no value; nothing is guessed. The call records that this
user enriched the contact; repeated calls return the same `enrichedAt`.

### export_contacts

CSV of the given contacts with a download link that expires after 15 minutes by default. Scope: `contacts:export`.

| Input        | Type                                           |
| ------------ | ---------------------------------------------- |
| `contactIds` | array of 1–500 strings matching `^cnt_[0-9]+$` |

```json
{
  "downloadUrl": "http://localhost:3000/exports/exp_…",
  "expiresAt": "2026-11-27T04:15:45.742Z",
  "rowCount": 5,
  "enrichedCount": 1
}
```

- Duplicate ids are dropped; row order follows the input.
- If any id does not exist, nothing is exported and the error lists `details.missingIds`.
- Email and LinkedIn columns are filled only for contacts the caller has enriched.
- The CSV is RFC 4180 (UTF-8 with BOM, CRLF, every field quoted). Cells starting with `=`, `+`, `-`, `@`, tab or
  carriage return are prefixed with `'` so spreadsheets do not run them as formulas.
- The link holds a random token, and only its SHA-256 is stored. It expires after `EXPORT_TTL_SECONDS` (15 minutes).

## Errors

Three layers, each where the MCP spec puts it:

| Situation                                  | What the client receives                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------- |
| Missing, invalid, expired or foreign token | HTTP `401` with `WWW-Authenticate: Bearer … resource_metadata="…"`                 |
| Token lacks the tool's scope               | HTTP `403` `insufficient_scope` with the required `scope`                          |
| Arguments break the input schema           | Tool result `isError: true`, text `Input validation error: …`                      |
| Domain failure                             | Tool result `isError: true`, text `{"error":{"code","message","details"?}}`        |
| Unexpected server failure                  | Tool result `isError: true`, code `INTERNAL_ERROR`; details only in the server log |
| Malformed JSON body                        | HTTP `400`, JSON-RPC `-32700`                                                      |

Domain error codes: `NOT_FOUND` (unknown company or contact id; `details.missingIds` for exports) and
`VALIDATION_ERROR` (for example an unknown country; `details.knownCountries` lists valid ones).

## HTTP endpoints

| Method & path                                   | Purpose                                                       |
| ----------------------------------------------- | ------------------------------------------------------------- |
| `POST /mcp`                                     | MCP endpoint (bearer token required)                          |
| `GET /.well-known/oauth-protected-resource/mcp` | Protected resource metadata (RFC 9728)                        |
| `GET /.well-known/oauth-authorization-server`   | Authorization server metadata (RFC 8414)                      |
| `POST /register`                                | Dynamic client registration (RFC 7591)                        |
| `GET /authorize`                                | Authorization request; renders the sign-in and consent page   |
| `POST /authorize`                               | Consent form submission; `303` to the client's `redirect_uri` |
| `POST /token`                                   | `authorization_code` and `refresh_token` grants               |
| `GET /exports/:token`                           | CSV download; `404` for unknown or expired links              |
| `GET /healthz`                                  | Liveness and database check                                   |

Authorization server behaviour:

- PKCE with `S256` is required; `plain` is rejected.
- `redirect_uri` must be registered and match exactly. Only `https` or loopback `http` URIs can be registered; for
  loopback URIs the port may differ at request time (RFC 8252).
- `resource` (RFC 8707) defaults to the MCP URL and must equal it; tokens are bound to it and the MCP endpoint
  rejects tokens issued for anything else.
- Authorization responses include `iss` (RFC 9207), including error responses.
- Clients register as public (`none`) or confidential (`client_secret_basic`, the default, or `client_secret_post`)
  and must authenticate at `/token` with exactly the registered method.
- `grant_types` defaults to `authorization_code` + `refresh_token`. A client registered with `authorization_code`
  only gets no refresh token, and its refresh requests fail with `unauthorized_client`.
- Codes are single-use and expire after 2 minutes. Reusing a code, or reusing a refresh token after rotation,
  revokes every token from that grant.
- Access tokens last 1 hour, refresh tokens 30 days, and refresh tokens rotate on every use. Codes, tokens and
  client secrets are stored only as SHA-256 hashes.
- The consent page shows the redirect host, warns about loopback redirects, sends a per-request CSP with
  `frame-ancestors 'none'`, and rejects form posts from other origins. Unknown emails and wrong passwords get the
  same message, with the same password-hashing cost.

Client ID Metadata Documents are not supported. Fetching client-supplied URLs adds a server-side request
forgery risk, and dynamic registration already serves Claude Desktop (via mcp-remote), Cursor and the MCP Inspector.

## Scopes

| Scope             | Grants                                               |
| ----------------- | ---------------------------------------------------- |
| `accounts:read`   | `search_companies`, `get_company`, `search_contacts` |
| `contacts:enrich` | `enrich_contact`                                     |
| `contacts:export` | `export_contacts`                                    |

A request without `scope` is granted all three. Scopes are checked per tool, so a narrower token keeps working for
the tools it covers and gets `403 insufficient_scope` for the rest.

## Rate limits

Responses carry `RateLimit` and `RateLimit-Policy` headers (IETF draft-8) and `Retry-After` on `429`.

| Applies to                          | Key       | Default                |
| ----------------------------------- | --------- | ---------------------- |
| `/mcp` after authentication         | user      | 120 per minute         |
| `/mcp` before authentication        | client IP | 4 × the per-user limit |
| `/authorize`, `/token`, `/register` | client IP | 60 per minute          |
| `POST /authorize` (sign-in)         | client IP | 10 per 15 minutes      |
| `GET /exports/:token`               | client IP | 30 per minute          |

Limits are kept in process memory; behind a load balancer with more than one instance, a shared store would be needed.
Set `TRUST_PROXY` to the number of proxies in front of the server so client IPs are read correctly.
