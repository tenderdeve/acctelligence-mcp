import { requireScopes, type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { searchContacts } from '../../services/contacts.js';
import { runTool } from '../result.js';
import { companyId, contactSummary } from '../schemas.js';
import type { McpDeps } from '../server.js';

export function registerSearchContacts(server: McpServer, { db, logger }: McpDeps): void {
  server.registerTool(
    'search_contacts',
    {
      title: 'Search contacts',
      description:
        'Find people, optionally at one company and/or by job title. jobTitle is a case-insensitive substring match ' +
        '(e.g. "engineer" matches "Senior Software Engineer"). Results are ordered by seniority, most senior first. ' +
        'Email and LinkedIn are not included; use enrich_contact for those. `total` is the number of matches before the limit.',
      inputSchema: z.object({
        companyId: companyId.optional(),
        jobTitle: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe(
            'Part of the job title to match, e.g. "engineer", "sales" or "Chief Technology". ' +
              'Abbreviations such as CTO are not expanded; use the words in the title.',
          ),
        limit: z.number().int().min(1).max(100).default(25).describe('Maximum number of contacts to return (1-100)'),
      }),
      outputSchema: z.object({
        contacts: z.array(contactSummary),
        total: z.number().int().describe('Number of matching contacts before the limit'),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      scopeChallenge: requireScopes('accounts:read'),
    },
    (args, ctx) =>
      runTool({ logger, tool: 'search_contacts', ctx, count: (out) => out.contacts.length }, () =>
        searchContacts(db, args),
      ),
  );
}
