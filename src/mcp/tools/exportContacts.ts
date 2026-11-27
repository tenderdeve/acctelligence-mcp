import { requireScopes, type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { createExport } from '../../services/exports.js';
import { requireUserId, runTool } from '../result.js';
import { contactId, exportResult } from '../schemas.js';
import type { McpDeps } from '../server.js';

export function registerExportContacts(server: McpServer, { db, logger, config }: McpDeps): void {
  server.registerTool(
    'export_contacts',
    {
      title: 'Export contacts to CSV',
      description:
        'Create a CSV file of the given contacts with their company details and return a download link that expires after 15 minutes by default. ' +
        'Email and LinkedIn columns are filled only for contacts you have enriched with enrich_contact; enrich first ' +
        'if the user wants them. Duplicate ids are ignored. Every call creates a new link.',
      inputSchema: z.object({
        contactIds: z
          .array(contactId)
          .min(1)
          .max(500)
          .describe('Contact ids from previous search_contacts results, e.g. ["cnt_1", "cnt_7"] (1-500)'),
      }),
      outputSchema: exportResult,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      scopeChallenge: requireScopes('contacts:export'),
    },
    ({ contactIds }, ctx) =>
      runTool({ logger, tool: 'export_contacts', ctx, count: (out) => out.rowCount }, () =>
        createExport(db, {
          userId: requireUserId(ctx),
          contactIds,
          baseUrl: config.issuer,
          ttlSeconds: config.exportTtlSeconds,
        }),
      ),
  );
}
