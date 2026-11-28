# acctelligence-mcp

An account intelligence platform exposed as an MCP server. AI clients can search companies, read company profiles,
find contacts, enrich contacts with email and LinkedIn, and export results to CSV. Access is protected with
OAuth 2.1 + PKCE, and the data lives in PostgreSQL.

- **MCP:** Streamable HTTP on `/mcp`, built on the official TypeScript SDK v2. One endpoint serves both
  2026-07-28 clients and clients on protocol 2025-11-25 or earlier.
- **Auth:** a built-in OAuth 2.1 authorization server with PKCE S256, dynamic client registration, resource-bound
  tokens, refresh-token rotation and replay detection. Each tool has its own scope.
- **Data:** PostgreSQL 16 with full-text and trigram search, plus seed data of 100 companies and 500 contacts.
- **Stack:** Node.js, TypeScript (strict), Express 5, `pg`, zod, pino. Tested with vitest against a real database.

## Docs and demo

- **Getting started (step by step):** [`docs/getting-started.md`](docs/getting-started.md)
- **Architecture diagram:** [`docs/architecture.png`](docs/architecture.png)
- **User flow diagram:** [`docs/user-flow.png`](docs/user-flow.png)
- **API reference** (tool schemas, errors, endpoints, scopes and limits): [`docs/api.md`](docs/api.md)
- **Demo video:** [`demo/acctelligence-demo.mp4`](demo/acctelligence-demo.mp4)

## Quick start

Requirements: Node.js 22.13+ and Docker (or an existing PostgreSQL 14+ with the `pg_trgm` extension available).

```bash
npm install
cp .env.example .env            # set DEMO_USER_PASSWORD (12+ characters)
docker compose up -d            # PostgreSQL with the app and test databases
npm run setup                   # migrate + seed (100 companies, 500 contacts, demo user)
npm run dev                     # http://localhost:3000, MCP endpoint http://localhost:3000/mcp
```

In a second terminal, run the scripted client. It walks through the whole flow: 401 → discovery → registration →
PKCE sign-in → tools → errors → refresh-token rotation.

```bash
npm run demo                    # signs in with DEMO_USER_EMAIL / DEMO_USER_PASSWORD
npm run demo -- --browser       # or approve the consent screen yourself
```

To run on another port, change both `PORT` and `PUBLIC_URL` in `.env`. `PUBLIC_URL` is the OAuth issuer and the
token audience, so it must be the URL clients actually use.

## Connect an MCP client

On first connect, the client registers itself, opens the consent page in your browser, and you sign in with the
demo user from `.env`. Ready-made configs are in [`examples/`](examples).

**Claude Desktop** (`claude_desktop_config.json`): Claude Desktop's own remote connectors need a public HTTPS URL,
so for a server on localhost use the `mcp-remote` bridge. It runs the OAuth flow and keeps the tokens.

```json
{
  "mcpServers": {
    "acctelligence": {
      "command": "npx",
      "args": ["-y", "mcp-remote@0.17.1", "http://localhost:3000/mcp"]
    }
  }
}
```

**Cursor** (`~/.cursor/mcp.json`):

```json
{ "mcpServers": { "acctelligence": { "url": "http://localhost:3000/mcp" } } }
```

**VS Code**: see [`examples/vscode.mcp.json`](examples/vscode.mcp.json).

**MCP Inspector**: run `npx @modelcontextprotocol/inspector` and connect to `http://localhost:3000/mcp` with
transport "Streamable HTTP". CORS is open on `/mcp`, `/token` and `/register` for browser-based clients.

Then try: _"Find AI companies in Australia, show me the engineers at the biggest one, enrich the first contact and
export them to CSV."_

## How it works

**Request path.** Every request passes a Host-header check, which guards against DNS rebinding. Requests to
`/mcp` then go through an IP rate limit, `requireBearerAuth`, which checks token validity, expiry and audience,
and a per-user rate limit. They then reach `createMcpHandler`, which builds a fresh `McpServer` per request. Tool
handlers call plain service functions in `src/services`, which hold all the SQL. Nothing is kept in memory
between requests, so the MCP handler keeps no state of its own.

**Authentication.** The MCP endpoint is an OAuth 2.1 resource server. A client that calls it without a token gets
a `401` that points to the protected resource metadata. From there it finds the authorization server metadata,
registers itself, and sends the user to `/authorize` with a PKCE challenge and the `resource` parameter. The user
signs in and approves on the consent page. The client then trades the code for an access token bound to this MCP
URL. Each tool declares the scope it needs:

- `accounts:read` for the three search and read tools
- `contacts:enrich` for `enrich_contact`
- `contacts:export` for `export_contacts`

A token missing a tool's scope gets `403 insufficient_scope`. The full OAuth behaviour is in
[docs/api.md](docs/api.md#http-endpoints).

**Search.** `search_companies` ignores generic words ("AI companies" becomes "AI"), requires every remaining term
(`websearch_to_tsquery`) and falls back to any term when nothing matches. Results are ranked by full-text rank plus
name similarity (`pg_trgm`). Countries can be given as a name, an ISO code or a common alias (`UK`, `USA`).
Job-title search is a case-insensitive substring match on a trigram index, with `%` and `_` treated as literal
characters.

**Enrichment and export.** Enrichment reveals data the platform already holds and records that the user enriched
that contact. It never guesses missing values. Exports include email and LinkedIn only for contacts the user has
enriched. Each export is stored as a CSV behind a random link that expires after 15 minutes by default. The CSV escapes quotes and guards
against formula injection.

## Design decisions

| Decision                                                      | Why                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCP SDK v2 (`@modelcontextprotocol/server`)                   | Implements MCP spec 2026-07-28 and still serves clients on 2025-11-25 or earlier from the same stateless handler.                                                                                                                                   |
| Authorization server built into the app                       | SDK v2 only provides the resource-server side. An in-app authorization server covered by 66 integration tests keeps the project self-contained, and `/mcp` depends only on a token verifier, so an external identity provider can replace it later. |
| Opaque tokens in PostgreSQL, stored as SHA-256                | Revocation takes effect immediately (replay detection revokes a whole grant), and no signing keys need managing. The cost is one indexed lookup per request.                                                                                        |
| Dynamic client registration, no Client ID Metadata Documents  | DCR is what Claude Desktop (via `mcp-remote`), Cursor and the Inspector use. Supporting metadata documents would mean fetching client-supplied URLs (an SSRF risk).                                                                                 |
| Scopes checked per tool                                       | The `401` stays scope-free so clients ask for every scope in one consent, while each tool still enforces least privilege.                                                                                                                           |
| PostgreSQL full-text search plus `pg_trgm`                    | Relevance ranking and indexed substring search without adding a search service.                                                                                                                                                                     |
| Plain SQL with typed row mapping, versioned `.sql` migrations | The queries (full-text search, `UPDATE … RETURNING` token consumption) use Postgres features an ORM does not express directly.                                                                                                                      |
| CSV kept in the database, not on disk                         | Works across instances with no file cleanup; exports are capped at 500 rows. Expired rows are purged every 10 minutes.                                                                                                                              |
| Rate limits in memory                                         | Correct for a single instance. With more than one instance, use a shared store (see [docs/api.md](docs/api.md#rate-limits)).                                                                                                                        |

## Non-functional requirements

| Requirement        | Where                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Error handling     | Three error layers that follow the MCP spec ([docs/api.md](docs/api.md#errors)). Domain errors are typed (`AppError`). Unexpected errors are logged with a stack trace and returned as a generic message. No stack traces reach clients.                                                                                                                    |
| Validation         | zod schemas on every tool input (the SDK enforces them and publishes them as JSON Schema). Outputs are checked against `outputSchema`. Environment config is validated at startup. OAuth parameters are validated strictly, including duplicate parameters, redirect URIs and `resource`. Database `CHECK` and foreign-key constraints back all of this up. |
| Logging            | Structured JSON (pino). Each request gets an id. One line per tool call with tool, user, duration and outcome. Tokens, codes, secrets, passwords and emails are redacted or never logged, and export tokens are masked in paths.                                                                                                                            |
| Rate limiting      | Per user on `/mcp`, per IP before authentication, on the OAuth endpoints, on sign-in and on downloads. Uses IETF draft-8 `RateLimit` headers; on `/mcp`, limit errors use the JSON-RPC error shape.                                                                                                                                                         |
| Type safety        | `strict`, `noUncheckedIndexedAccess` and `verbatimModuleSyntax`. Database rows are typed explicitly. Tool inputs and outputs are inferred from zod. The ESLint `strictTypeChecked` rules are enabled.                                                                                                                                                       |
| API documentation  | [docs/api.md](docs/api.md), checked against the live tool list by `test/unit/docs.test.ts`. The tools also describe themselves through `tools/list`.                                                                                                                                                                                                        |
| Clean architecture | Each layer has one job: HTTP composition in `src/app.ts`, `src/http/*`; MCP tools in `src/mcp/*`; OAuth in `src/oauth/*`; domain logic and SQL in `src/services/*`; database in `src/db/*`. Services don't import Express or MCP.                                                                                                                           |
| Readable code      | One module per concern, one tool per file, names taken from the domain, Prettier formatting, and one-line comments that explain why.                                                                                                                                                                                                                        |

## Project layout

```
src/
  index.ts            startup, graceful shutdown, expired-row sweeper
  app.ts              Express composition: host check, metadata, OAuth, /mcp, downloads
  config.ts           validated environment
  http/               rate limits, request logging, CORS, errors, CSV downloads
  mcp/                McpServer factory, one file per tool, shared schemas, result/error mapping
  oauth/              authorization server: router, consent page, store, token verifier, PKCE and crypto
  services/           companies, contacts, enrichment, exports, CSV, countries, cleanup (SQL lives here)
  db/                 pool, transaction helper, migration runner, migrations/*.sql
scripts/              migrate, seed (deterministic generator), demo client
test/unit/            pure logic: crypto, PKCE, CSV, redirect URIs, scopes, config, search parsing, docs drift
test/integration/     real HTTP + PostgreSQL: OAuth flows, MCP over both protocol eras, exports, HTTP behaviour, seed
docs/                 api.md, architecture diagram
examples/             client configurations
```

## Development

| Command                      |                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run dev`                | Start with reload                                                                            |
| `npm run build && npm start` | Compile to `dist/` and run                                                                   |
| `npm run setup`              | `db:migrate` + `db:seed` (the seed resets account data and keeps users and OAuth clients)    |
| `npm test`                   | Unit and integration tests; needs `TEST_DATABASE_URL`, whose schema is dropped and recreated |
| `npm run check`              | Typecheck, lint, format check and tests                                                      |

Configuration is read from the environment (or `.env`); every variable with its default is listed in
[`.env.example`](.env.example). With `HOST=0.0.0.0` behind a proxy, set `PUBLIC_URL` to the public HTTPS URL,
`ALLOWED_HOSTS` to the hostnames you serve, and `TRUST_PROXY` to the number of proxies in front of the server.

## Seed data

`npm run db:seed` generates the same data every time from a fixed seed. It creates 100 invented companies across
12 industries and 10 countries, weighted towards Australia, and 500 contacts with titles that fit their department
and seniority. 5 Australian AI companies are included, so the example query `"AI companies"` + `"Australia"`
from the brief returns results. The data also covers these edge cases:

- names with Unicode characters and apostrophes
- 37 contacts have no email, 47 have no LinkedIn and 3 have neither
- 4 companies have no founding year

The seed also creates the demo user from `DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD`.

## Known limits

- Rate limits are in memory and per instance.
- There is a single seeded user and no sign-up flow. The consent page is a sign-in form for that user.
- Exports are synchronous and capped at 500 contacts, which covers all 500 seeded contacts. Larger exports would need streaming
  or a background job.
