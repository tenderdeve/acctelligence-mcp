import { withTransaction, type Db, type DbClient } from '../../src/db/pool.js';
import { hashPassword } from '../../src/oauth/crypto.js';
import { generateSeedData } from './generate.js';

export interface SeedOptions {
  demoEmail: string;
  demoPassword: string;
}

export interface SeedCounts {
  countries: number;
  companies: number;
  contacts: number;
}

const MIN_PASSWORD_LENGTH = 12;

/** Inserts all given rows in one statement using query parameters. */
async function insertRows(client: DbClient, table: string, columns: readonly string[], rows: readonly unknown[][]) {
  const params: unknown[] = [];
  const tuples = rows.map((row) => `(${row.map((value) => `$${params.push(value)}`).join(', ')})`);
  await client.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`, params);
}

/** Replaces all company and contact data and creates or updates the demo user. */
export async function seedDatabase(db: Db, { demoEmail, demoPassword }: SeedOptions): Promise<SeedCounts> {
  const email = demoEmail.trim().toLowerCase();
  if (!email.includes('@')) throw new Error('Demo user email must be an email address');
  if (demoPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Demo user password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  const data = generateSeedData();
  const passwordHash = await hashPassword(demoPassword);

  await withTransaction(db, async (client) => {
    await client.query('TRUNCATE countries, companies, contacts, contact_enrichments, exports CASCADE');
    await insertRows(
      client,
      'countries',
      ['code', 'name'],
      data.countries.map((c) => [c.code, c.name]),
    );
    await insertRows(
      client,
      'companies',
      [
        'id',
        'name',
        'domain',
        'website',
        'industry',
        'employees',
        'country_code',
        'city',
        'founded_year',
        'description',
        'tags',
      ],
      data.companies.map((c) => [
        c.id,
        c.name,
        c.domain,
        c.website,
        c.industry,
        c.employees,
        c.countryCode,
        c.city,
        c.foundedYear,
        c.description,
        c.tags,
      ]),
    );
    await insertRows(
      client,
      'contacts',
      [
        'id',
        'company_id',
        'first_name',
        'last_name',
        'title',
        'department',
        'seniority',
        'city',
        'country_code',
        'email',
        'linkedin_url',
      ],
      data.contacts.map((c) => [
        c.id,
        c.companyId,
        c.firstName,
        c.lastName,
        c.title,
        c.department,
        c.seniority,
        c.city,
        c.countryCode,
        c.email,
        c.linkedinUrl,
      ]),
    );
    await client.query(
      `INSERT INTO users (email, display_name, password_hash) VALUES ($1, 'Demo User', $2)
       ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name, password_hash = EXCLUDED.password_hash`,
      [email, passwordHash],
    );
  });

  return { countries: data.countries.length, companies: data.companies.length, contacts: data.contacts.length };
}
