import type { Queryable } from '../db/pool.js';
import { notFound } from '../errors.js';

interface EnrichmentRow {
  email: string | null;
  linkedin_url: string | null;
  enriched_at: Date;
}

/** Saves that the user enriched this contact and returns its email and LinkedIn. */
export async function enrichContact(
  db: Queryable,
  userId: string,
  contactId: string,
): Promise<{ contactId: string; email: string | null; linkedin: string | null; enrichedAt: string }> {
  await db.query(
    `INSERT INTO contact_enrichments (user_id, contact_id)
     SELECT $1, id FROM contacts WHERE id = $2
     ON CONFLICT (user_id, contact_id) DO NOTHING`,
    [userId, contactId],
  );
  const { rows } = await db.query<EnrichmentRow>(
    `SELECT ct.email, ct.linkedin_url, e.enriched_at
     FROM contacts ct
     JOIN contact_enrichments e ON e.contact_id = ct.id AND e.user_id = $1
     WHERE ct.id = $2`,
    [userId, contactId],
  );
  const r = rows[0];
  if (!r) throw notFound(`Contact "${contactId}" not found`);
  return { contactId, email: r.email, linkedin: r.linkedin_url, enrichedAt: r.enriched_at.toISOString() };
}
