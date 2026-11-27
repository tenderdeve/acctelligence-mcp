export const SCOPES = ['accounts:read', 'contacts:enrich', 'contacts:export'] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_DESCRIPTIONS: Record<Scope, string> = {
  'accounts:read': 'Search companies and contacts and view company details',
  'contacts:enrich': 'Reveal email addresses and LinkedIn profiles of contacts',
  'contacts:export': 'Export contacts to downloadable CSV files',
};

const isScope = (value: string): value is Scope => (SCOPES as readonly string[]).includes(value);

/** Reads a space separated scope list. Empty means all scopes, and any unknown scope fails the whole list. */
export function parseScopeParam(raw: string | undefined): Scope[] | null {
  const requested = (raw ?? '').split(' ').filter(Boolean);
  if (requested.length === 0) return [...SCOPES];
  if (!requested.every(isScope)) return null;
  return SCOPES.filter((scope) => requested.includes(scope));
}
