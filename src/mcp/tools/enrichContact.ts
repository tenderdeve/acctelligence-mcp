import { requireScopes, type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { enrichContact } from '../../services/enrichment.js';
import { requireUserId, runTool } from '../result.js';
import { contactId, enrichment } from '../schemas.js';
import type { McpDeps } from '../server.js';

export function registerEnrichContact(server: McpServer, { db, logger }: McpDeps): void {
  server.registerTool(
    'enrich_contact',
    {
      title: 'Enrich contact',
      description:
        'Reveal the work email and LinkedIn URL of one contact and record that you enriched it; enriched contacts ' +
        'include these fields in export_contacts. Either field is null when none is on file. Calling it again for the ' +
        'same contact returns the same data and keeps the original enrichedAt.',
      inputSchema: z.object({ contactId }),
      outputSchema: enrichment,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      scopeChallenge: requireScopes('contacts:enrich'),
    },
    ({ contactId }, ctx) =>
      runTool({ logger, tool: 'enrich_contact', ctx }, () => enrichContact(db, requireUserId(ctx), contactId)),
  );
}
