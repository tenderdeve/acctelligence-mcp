import type { Queryable } from '../db/pool.js';
import { invalid } from '../errors.js';

/** Other common names for countries, like UK or USA. */
export const COUNTRY_ALIASES: Readonly<Record<string, string>> = {
  UK: 'GB',
  USA: 'US',
  'UNITED STATES OF AMERICA': 'US',
};

interface CountryRow {
  code: string;
  name: string;
}

/** Finds a country by its code, name or common alias, ignoring case. */
export async function resolveCountry(db: Queryable, input: string): Promise<{ code: string; name: string }> {
  const trimmed = input.trim();
  const lookup = COUNTRY_ALIASES[trimmed.toUpperCase()] ?? trimmed;
  const { rows } = await db.query<CountryRow>(
    'SELECT code, name FROM countries WHERE code = upper($1) OR lower(name) = lower($1) LIMIT 1',
    [lookup],
  );
  const match = rows[0];
  if (match) return { code: match.code, name: match.name };

  const known = await db.query<{ name: string }>('SELECT name FROM countries ORDER BY name');
  throw invalid(`Unknown country "${trimmed}"`, { knownCountries: known.rows.map((r) => r.name) });
}
