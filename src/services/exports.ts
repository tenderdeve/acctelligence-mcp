import { withTransaction } from '../db/pool.js';
import type { Db, Queryable } from '../db/pool.js';
import { notFound } from '../errors.js';
import { randomToken, sha256 } from '../oauth/crypto.js';
import { toCsv } from './csv.js';

const HEADER = [
  'contact_id',
  'first_name',
  'last_name',
  'title',
  'department',
  'seniority',
  'company_id',
  'company_name',
  'company_domain',
  'company_industry',
  'company_country',
  'email',
  'linkedin',
] as const;

interface ExportRow {
  id: string;
  first_name: string;
  last_name: string;
  title: string;
  department: string;
  seniority: string;
  company_id: string;
  company_name: string;
  company_domain: string;
  company_industry: string;
  company_country: string;
  email: string | null;
  linkedin_url: string | null;
  enriched: boolean;
}

export async function createExport(
  db: Db,
  p: { userId: string; contactIds: string[]; baseUrl: string; ttlSeconds: number },
): Promise<{ downloadUrl: string; expiresAt: string; rowCount: number; enrichedCount: number }> {
  const ids = [...new Set(p.contactIds)];
  const token = randomToken('exp');

  return withTransaction(db, async (client) => {
    const { rows } = await client.query<ExportRow>(
      `SELECT ct.id, ct.first_name, ct.last_name, ct.title, ct.department, ct.seniority, ct.company_id,
              c.name AS company_name, c.domain AS company_domain, c.industry AS company_industry,
              co.name AS company_country, ct.email, ct.linkedin_url, e.contact_id IS NOT NULL AS enriched
       FROM contacts ct
       JOIN companies c ON c.id = ct.company_id
       JOIN countries co ON co.code = c.country_code
       LEFT JOIN contact_enrichments e ON e.contact_id = ct.id AND e.user_id = $2
       WHERE ct.id = ANY($1::text[])`,
      [ids, p.userId],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    const missingIds = ids.filter((id) => !byId.has(id));
    if (missingIds.length > 0) throw notFound(`${missingIds.length} contact ids do not exist`, { missingIds });

    const ordered = ids.map((id) => byId.get(id)).filter((r) => r !== undefined);
    // Only include email and LinkedIn for contacts this user has enriched.
    const csv = toCsv(
      HEADER,
      ordered.map((r) => [
        r.id,
        r.first_name,
        r.last_name,
        r.title,
        r.department,
        r.seniority,
        r.company_id,
        r.company_name,
        r.company_domain,
        r.company_industry,
        r.company_country,
        r.enriched ? r.email : null,
        r.enriched ? r.linkedin_url : null,
      ]),
    );

    const inserted = await client.query<{ expires_at: Date }>(
      `INSERT INTO exports (user_id, token_hash, csv, row_count, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))
       RETURNING expires_at`,
      [p.userId, sha256(token), csv, ordered.length, p.ttlSeconds],
    );
    const expiresAt = inserted.rows[0]?.expires_at;
    if (!expiresAt) throw new Error('Export insert returned no row');

    return {
      downloadUrl: `${p.baseUrl.replace(/\/+$/, '')}/exports/${token}`,
      expiresAt: expiresAt.toISOString(),
      rowCount: ordered.length,
      enrichedCount: ordered.filter((r) => r.enriched).length,
    };
  });
}

export async function findDownload(db: Queryable, token: string): Promise<{ csv: string; createdAt: Date } | null> {
  const { rows } = await db.query<{ csv: string; created_at: Date }>(
    'SELECT csv, created_at FROM exports WHERE token_hash = $1 AND expires_at > now()',
    [sha256(token)],
  );
  const r = rows[0];
  return r ? { csv: r.csv, createdAt: r.created_at } : null;
}
