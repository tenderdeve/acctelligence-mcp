import type { Queryable } from '../db/pool.js';
import { notFound } from '../errors.js';
import { resolveCountry } from './countries.js';

export interface CompanySummary {
  id: string;
  name: string;
  industry: string;
  employees: number;
  country: string;
}

export interface CompanyDetails extends CompanySummary {
  website: string;
  domain: string;
  countryCode: string;
  city: string;
  foundedYear: number | null;
  description: string;
  tags: string[];
  contactCount: number;
}

// Generic words like companies or startups that are ignored in searches.
const GENERIC_NOUNS = new Set([
  'company',
  'companies',
  'firm',
  'firms',
  'business',
  'businesses',
  'startup',
  'startups',
  'org',
  'organisation',
  'organization',
  'inc',
  'ltd',
  'pty',
  'llc',
  'corp',
]);

export function normaliseQuery(query: string): string {
  // Treat hyphens, underscores and slashes as spaces, so machine-learning means machine learning.
  return query
    .toLowerCase()
    .replace(/(?<=[\p{L}\p{N}])[-_/]+(?=[\p{L}\p{N}])/gu, ' ')
    .split(/\s+/)
    .filter((word) => word && !GENERIC_NOUNS.has(word.replace(/[^\p{L}\p{N}]/gu, '')))
    .join(' ');
}

// User text is always passed as a query parameter, never joined into the SQL.
const AND_QUERY = "websearch_to_tsquery('english', $1)";
const OR_QUERY = "replace(plainto_tsquery('english', $1)::text, ' & ', ' | ')::tsquery";

interface SummaryRow {
  id: string;
  name: string;
  industry: string;
  employees: number;
  country: string;
  total: number;
}

const toSummary = (r: SummaryRow): CompanySummary => ({
  id: r.id,
  name: r.name,
  industry: r.industry,
  employees: r.employees,
  country: r.country,
});

function textSearch(db: Queryable, tsquery: string, text: string, countryCode: string | null, limit: number) {
  return db.query<SummaryRow>(
    `WITH q AS (SELECT ${tsquery} AS tsq)
     SELECT c.id, c.name, c.industry, c.employees, co.name AS country, count(*) OVER () AS total
     FROM companies c
     JOIN countries co ON co.code = c.country_code
     CROSS JOIN q
     WHERE ($2::text IS NULL OR c.country_code = $2)
       AND (numnode(q.tsq) = 0 OR c.search_vector @@ q.tsq)
     ORDER BY ts_rank_cd(c.search_vector, q.tsq) DESC, word_similarity($1, c.name) DESC,
              c.employees DESC, substring(c.id from 5)::int
     LIMIT $3`,
    [text, countryCode, limit],
  );
}

export async function searchCompanies(
  db: Queryable,
  p: { query?: string; country?: string; limit: number },
): Promise<{ results: CompanySummary[]; total: number }> {
  const countryCode = p.country === undefined ? null : (await resolveCountry(db, p.country)).code;
  const text = normaliseQuery(p.query ?? '');

  let rows: SummaryRow[];
  if (text) {
    rows = (await textSearch(db, AND_QUERY, text, countryCode, p.limit)).rows;
    // No result with all words, so try again with any word.
    if (rows.length === 0) rows = (await textSearch(db, OR_QUERY, text, countryCode, p.limit)).rows;
  } else {
    rows = (
      await db.query<SummaryRow>(
        `SELECT c.id, c.name, c.industry, c.employees, co.name AS country, count(*) OVER () AS total
         FROM companies c
         JOIN countries co ON co.code = c.country_code
         WHERE ($1::text IS NULL OR c.country_code = $1)
         ORDER BY c.employees DESC, substring(c.id from 5)::int
         LIMIT $2`,
        [countryCode, p.limit],
      )
    ).rows;
  }

  return { results: rows.map(toSummary), total: rows[0]?.total ?? 0 };
}

interface DetailsRow {
  id: string;
  name: string;
  industry: string;
  employees: number;
  country: string;
  website: string;
  domain: string;
  country_code: string;
  city: string;
  founded_year: number | null;
  description: string;
  tags: string[];
  contact_count: number;
}

export async function getCompany(db: Queryable, id: string): Promise<CompanyDetails> {
  const { rows } = await db.query<DetailsRow>(
    `SELECT c.id, c.name, c.industry, c.employees, co.name AS country, c.website, c.domain, c.country_code,
            c.city, c.founded_year, c.description, c.tags,
            (SELECT count(*) FROM contacts ct WHERE ct.company_id = c.id) AS contact_count
     FROM companies c
     JOIN countries co ON co.code = c.country_code
     WHERE c.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) throw notFound(`Company "${id}" not found`);
  return {
    id: r.id,
    name: r.name,
    industry: r.industry,
    employees: r.employees,
    country: r.country,
    website: r.website,
    domain: r.domain,
    countryCode: r.country_code,
    city: r.city,
    foundedYear: r.founded_year,
    description: r.description,
    tags: r.tags,
    contactCount: r.contact_count,
  };
}
