import type { Queryable } from '../db/pool.js';
import { notFound } from '../errors.js';

export interface ContactSummary {
  id: string;
  name: string;
  title: string;
  department: string;
  seniority: string;
  companyId: string;
  companyName: string;
}

interface ContactRow {
  id: string;
  first_name: string;
  last_name: string;
  title: string;
  department: string;
  seniority: string;
  company_id: string;
  company_name: string;
  total: number;
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

export async function searchContacts(
  db: Queryable,
  p: { companyId?: string; jobTitle?: string; limit: number },
): Promise<{ contacts: ContactSummary[]; total: number }> {
  if (p.companyId !== undefined) {
    const exists = await db.query('SELECT 1 FROM companies WHERE id = $1', [p.companyId]);
    if (exists.rowCount === 0) throw notFound(`Company "${p.companyId}" not found`);
  }

  const { rows } = await db.query<ContactRow>(
    `SELECT ct.id, ct.first_name, ct.last_name, ct.title, ct.department, ct.seniority,
            ct.company_id, c.name AS company_name, count(*) OVER () AS total
     FROM contacts ct
     JOIN companies c ON c.id = ct.company_id
     WHERE ($1::text IS NULL OR ct.company_id = $1)
       AND ($2::text IS NULL OR ct.title ILIKE '%' || $2 || '%' ESCAPE '\\')
     ORDER BY array_position(ARRAY['executive', 'vp', 'director', 'manager', 'senior', 'mid', 'junior'], ct.seniority),
              ct.last_name, ct.first_name, substring(ct.id from 5)::int
     LIMIT $3`,
    [p.companyId ?? null, p.jobTitle === undefined ? null : escapeLike(p.jobTitle), p.limit],
  );

  return {
    contacts: rows.map((r) => ({
      id: r.id,
      name: `${r.first_name} ${r.last_name}`,
      title: r.title,
      department: r.department,
      seniority: r.seniority,
      companyId: r.company_id,
      companyName: r.company_name,
    })),
    total: rows[0]?.total ?? 0,
  };
}
