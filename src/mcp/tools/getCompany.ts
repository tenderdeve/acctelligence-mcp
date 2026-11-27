import { requireScopes, type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { getCompany } from '../../services/companies.js';
import { runTool } from '../result.js';
import { companyDetails, companyId } from '../schemas.js';
import type { McpDeps } from '../server.js';

export function registerGetCompany(server: McpServer, { db, logger }: McpDeps): void {
  server.registerTool(
    'get_company',
    {
      title: 'Get company details',
      description:
        'Get the full profile of one company: website, domain, location, founding year, description, tags and how many ' +
        'contacts are on file. Use an id returned by search_companies.',
      inputSchema: z.object({ companyId }),
      outputSchema: companyDetails,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      scopeChallenge: requireScopes('accounts:read'),
    },
    ({ companyId }, ctx) => runTool({ logger, tool: 'get_company', ctx }, () => getCompany(db, companyId)),
  );
}
