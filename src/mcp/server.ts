import { McpServer } from '@modelcontextprotocol/server';
import type { Config } from '../config.js';
import type { Db } from '../db/pool.js';
import type { Logger } from '../logger.js';
import { registerEnrichContact } from './tools/enrichContact.js';
import { registerExportContacts } from './tools/exportContacts.js';
import { registerGetCompany } from './tools/getCompany.js';
import { registerSearchCompanies } from './tools/searchCompanies.js';
import { registerSearchContacts } from './tools/searchContacts.js';

export const SERVER_VERSION = '1.0.0';

export interface McpDeps {
  db: Db;
  logger: Logger;
  config: Config;
}

const INSTRUCTIONS = `Acctelligence is a B2B account intelligence database of companies and the people who work there.

Typical flow:
1. search_companies to find companies by keywords and/or country.
2. get_company for the full profile of one company.
3. search_contacts to find people at a company, optionally filtered by job title.
4. enrich_contact to reveal a contact's work email and LinkedIn URL.
5. export_contacts to produce a CSV download link for a list of contacts.

Ids (cmp_... for companies, cnt_... for contacts) must come from earlier tool results; never invent them.
Exports include email and LinkedIn only for contacts that were enriched first. Download links expire after 15 minutes by default, so share them with the user right away.`;

export function createMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer({ name: 'acctelligence', version: SERVER_VERSION }, { instructions: INSTRUCTIONS });
  registerSearchCompanies(server, deps);
  registerGetCompany(server, deps);
  registerSearchContacts(server, deps);
  registerEnrichContact(server, deps);
  registerExportContacts(server, deps);
  return server;
}
