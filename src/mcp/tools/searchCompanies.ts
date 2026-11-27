import { requireScopes, type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { searchCompanies } from '../../services/companies.js';
import { runTool } from '../result.js';
import { companySummary } from '../schemas.js';
import type { McpDeps } from '../server.js';

export function registerSearchCompanies(server: McpServer, { db, logger }: McpDeps): void {
  server.registerTool(
    'search_companies',
    {
      title: 'Search companies',
      description:
        'Find companies by keywords and/or country. The query matches company names, industries, tags and descriptions ' +
        '(e.g. "AI", "fintech payments"); results are ranked by relevance, then by employee count. Omit the query to list the ' +
        'largest companies, optionally within one country. Returns summaries with ids for get_company and search_contacts; ' +
        '`total` is the number of matches before the limit.',
      inputSchema: z.object({
        query: z
          .string()
          .max(200)
          .optional()
          .describe('Keywords describing the companies, e.g. "AI" or "cybersecurity"; omit to match all companies'),
        country: z
          .string()
          .min(2)
          .max(60)
          .optional()
          .describe('Country name or ISO 3166-1 alpha-2 code, e.g. "Australia" or "AU"'),
        limit: z.number().int().min(1).max(50).default(10).describe('Maximum number of companies to return (1-50)'),
      }),
      outputSchema: z.object({
        results: z.array(companySummary),
        total: z.number().int().describe('Number of matching companies before the limit'),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      scopeChallenge: requireScopes('accounts:read'),
    },
    (args, ctx) =>
      runTool({ logger, tool: 'search_companies', ctx, count: (out) => out.results.length }, () =>
        searchCompanies(db, args),
      ),
  );
}
