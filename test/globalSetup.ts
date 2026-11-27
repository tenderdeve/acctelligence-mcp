import { createPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { seedDatabase } from '../scripts/seed/index.js';
import { TEST_USER, testDatabaseUrl } from './helpers.js';

/** Rebuilds the test database once before the tests run. */
export default async function setup(): Promise<void> {
  const db = createPool(testDatabaseUrl());
  try {
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await migrate(db);
    await seedDatabase(db, { demoEmail: TEST_USER.email, demoPassword: TEST_USER.password });
  } finally {
    await db.end();
  }
}
