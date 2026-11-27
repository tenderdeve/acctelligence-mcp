import { z } from 'zod';

export const companyId = z
  .string()
  .regex(/^cmp_[0-9]+$/, 'Company ids look like "cmp_42"')
  .describe('Company id from a previous search_companies result, e.g. "cmp_42"');

export const contactId = z
  .string()
  .regex(/^cnt_[0-9]+$/, 'Contact ids look like "cnt_42"')
  .describe('Contact id from a previous search_contacts result, e.g. "cnt_42"');

const timestamp = z.string().describe('ISO 8601 timestamp (UTC)');

export const companySummary = z.object({
  id: z.string().describe('Company id, e.g. "cmp_42"'),
  name: z.string(),
  industry: z.string(),
  employees: z.number().int().describe('Approximate headcount'),
  country: z.string().describe('Country name'),
});

export const companyDetails = companySummary.extend({
  website: z.string(),
  domain: z.string(),
  countryCode: z.string().describe('ISO 3166-1 alpha-2 country code'),
  city: z.string(),
  foundedYear: z.number().int().nullable().describe('Year founded, null when unknown'),
  description: z.string(),
  tags: z.array(z.string()),
  contactCount: z.number().int().describe('Number of contacts on file for this company'),
});

export const contactSummary = z.object({
  id: z.string().describe('Contact id, e.g. "cnt_42"'),
  name: z.string().describe('Full name'),
  title: z.string().describe('Job title'),
  department: z.string(),
  seniority: z.string().describe('One of executive, vp, director, manager, senior, mid, junior'),
  companyId: z.string(),
  companyName: z.string(),
});

export const enrichment = z.object({
  contactId: z.string(),
  email: z.string().nullable().describe('Work email, null when none is on file'),
  linkedin: z.string().nullable().describe('LinkedIn profile URL, null when none is on file'),
  enrichedAt: timestamp.describe('When this user first enriched the contact (ISO 8601, UTC)'),
});

export const exportResult = z.object({
  downloadUrl: z.string().describe('Link to the CSV file; share it with the user as is'),
  expiresAt: timestamp.describe('When the download link stops working (ISO 8601, UTC)'),
  rowCount: z.number().int().describe('Number of contacts in the file'),
  enrichedCount: z.number().int().describe('Rows that include email/LinkedIn because the contact was enriched'),
});
