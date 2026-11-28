import { readFileSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { createMcpServer, type McpDeps } from '../../src/mcp/server.js';
import { SCOPES } from '../../src/oauth/scopes.js';

const apiDoc = readFileSync(new URL('../../docs/api.md', import.meta.url), 'utf8');

// Listing tools does not use the database, so empty deps are enough.
async function listTools() {
  const handler = createMcpHandler(() => createMcpServer({} as McpDeps));
  const transport = new StreamableHTTPClientTransport(new URL('http://docs.test/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  const client = new Client({ name: 'docs-test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(transport);
  try {
    return (await client.listTools()).tools;
  } finally {
    await client.close();
    await handler.close();
  }
}

describe('docs/api.md', () => {
  it('documents every tool and each of its input fields', async () => {
    const tools = await listTools();
    expect(tools).toHaveLength(5);
    for (const tool of tools) {
      expect(apiDoc).toContain(`### ${tool.name}`);
      for (const field of Object.keys(tool.inputSchema.properties ?? {})) expect(apiDoc).toContain(`\`${field}\``);
    }
  });

  it('documents every scope', () => {
    for (const scope of SCOPES) expect(apiDoc).toContain(`\`${scope}\``);
  });
});
