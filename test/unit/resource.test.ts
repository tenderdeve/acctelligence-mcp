import { describe, expect, it } from 'vitest';
import { canonicalResource } from '../../src/oauth/resource.js';

const mcpUrl = new URL('https://mcp.example.com/mcp');

describe('canonicalResource', () => {
  it('defaults to the MCP URL when absent', () => {
    expect(canonicalResource(undefined, mcpUrl)).toBe('https://mcp.example.com/mcp');
  });

  it.each([
    'https://mcp.example.com/mcp',
    'https://mcp.example.com/mcp/',
    'HTTPS://MCP.Example.com/mcp',
    'https://mcp.example.com:443/mcp',
  ])('normalises %s to the canonical URL', (raw) => {
    expect(canonicalResource(raw, mcpUrl)).toBe('https://mcp.example.com/mcp');
  });

  it.each([
    '',
    'mcp.example.com/mcp',
    'https://mcp.example.com',
    'https://mcp.example.com/',
    'https://mcp.example.com/MCP',
    'https://mcp.example.com/mcp//',
    'https://mcp.example.com/mcp?x=1',
    'https://mcp.example.com/mcp#frag',
    'http://mcp.example.com/mcp',
    'https://other.example.com/mcp',
  ])('rejects %s', (raw) => {
    expect(canonicalResource(raw, mcpUrl)).toBeNull();
  });
});
