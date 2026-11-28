# Getting started

A step by step guide for a first time visitor, from cloning the repo to prompting Claude and testing errors.

## 1. Prerequisites

- Install [Node.js](https://nodejs.org) 22.13 or newer. Check with `node -v`.
- Install [Docker Desktop](https://www.docker.com/products/docker-desktop) and start it. Check with `docker -v`.
- Install [git](https://git-scm.com). Check with `git --version`.
- Optional: install [Claude Desktop](https://claude.ai/download) for steps 9 to 11.

## 2. Clone and install

```bash
git clone https://github.com/tenderdeve/acctelligence-mcp.git
cd acctelligence-mcp
npm install
```

## 3. Environment

```bash
cp .env.example .env
```

- Open `.env` and set `DEMO_USER_PASSWORD` to any password of 12 or more characters.
- You will sign in with `DEMO_USER_EMAIL` (`demo@acctelligence.dev`) and this password later.
- Leave everything else as it is.

## 4. Database

```bash
docker compose up -d
docker compose ps
```

- Wait until the `postgres` service shows `healthy`.
- This creates the app database and the test database.

```bash
npm run setup
```

- Expect `Applied migrations: 001_init.sql` and `Seeded 10 countries, 100 companies, 500 contacts`.

## 5. Run the checks

```bash
npm run check
```

- Runs the type check, lint, format check and all tests.
- Expect `Tests  237 passed (237)`.

## 6. Start the server

```bash
npm run dev
```

- Expect `listening` with `mcpUrl: "http://localhost:3000/mcp"`.
- Keep this terminal open. Every request is logged here.

## 7. Test from a second terminal

```bash
curl -s localhost:3000/healthz
```

- Expect `{"status":"ok"}`.

```bash
curl -i -X POST localhost:3000/mcp -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

- Expect `HTTP/1.1 401 Unauthorized` and a `WWW-Authenticate` header that points to the resource metadata.

```bash
curl -s localhost:3000/.well-known/oauth-protected-resource/mcp
curl -s localhost:3000/.well-known/oauth-authorization-server
```

- Expect the MCP resource, the three scopes, the OAuth endpoints and `S256` for PKCE.

## 8. Run the scripted client

```bash
npm run demo
```

- Signs in with the demo user, then runs every tool, two error cases and refresh token rotation.
- Expect `Demo complete.` at the end.

```bash
npm run demo -- --browser
```

- Prints a sign-in link. Open it in your browser.
- Sign in with the demo email and password from `.env`, then click **Allow access**.
- Try a wrong password once to see `Invalid email or password`.
- The browser shows `Authorization complete`, and the terminal continues to `Demo complete.`

## 9. Add the server to Claude Desktop

Open the Claude Desktop config file:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

Paste this and save:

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

- If Claude cannot find `npx`, run `which npx` and use that full path as `command`.
- Quit Claude Desktop completely and open it again.
- A consent page opens in your browser. Sign in with the demo user and click **Allow access**.
- In Claude, check **Settings → Desktop app → Local MCP servers**. `acctelligence` should show `Running`.
- In a chat, open **+ → Plugins** and make sure `acctelligence` is switched on. It lists five tools.

## 10. Prompt Claude

Send these one at a time in the same chat:

1. `Find AI companies in Australia using acctelligence`
2. `Show full details of Harbourline Neural`
3. `Find engineers at that company`
4. `Enrich the first contact`
5. `Export all those contacts to CSV`

- Prompt 1 should list 5 companies, largest first.
- Prompt 4 reveals a work email and LinkedIn URL.
- Prompt 5 returns a download link. Open it on the same computer to download the CSV.
- The link expires after 15 minutes. Only enriched contacts have email and LinkedIn in the file.

## 11. Try the error handling

1. `Get company cmp_999999` returns not found.
2. `Call search_companies with limit 500` fails validation because the maximum is 50.
3. `Search companies in Atlantis` returns the list of valid countries.

- On the consent page, a wrong password shows `Invalid email or password`.
- Clicking **Deny** on the consent page gives the client no token.
- Watch the server terminal. Each request and tool call is logged as one line.

## 12. Stop and clean up

- Stop the server with `Ctrl+C` in its terminal.
- Stop the database with `docker compose down`. Add `-v` to also delete its data.
- To sign in to Claude Desktop again from scratch, quit Claude and run `rm -rf ~/.mcp-auth`.

## Troubleshooting

- **Port 3000 is in use:** change both `PORT` and `PUBLIC_URL` in `.env`, and the URL in the Claude config.
- **Port 5432 is in use:** stop your local PostgreSQL, or change the left port in `docker-compose.yml` and in both database URLs in `.env`.
- **`npm run setup` fails on the password:** `DEMO_USER_PASSWORD` must be at least 12 characters.
- **Claude shows no tools:** make sure `npm run dev` is running, then fully quit and reopen Claude Desktop.
- **The CSV link does not open:** it only works on the computer running the server and expires after 15 minutes.

More detail: [README](../README.md) and [API reference](api.md).
