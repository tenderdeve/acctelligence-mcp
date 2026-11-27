import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { seedDatabase } from './seed/index.js';

const demoEmail = process.env.DEMO_USER_EMAIL;
const demoPassword = process.env.DEMO_USER_PASSWORD;
if (!demoEmail || !demoPassword) {
  console.error('DEMO_USER_EMAIL and DEMO_USER_PASSWORD must be set (see .env.example).');
  process.exit(1);
}

const db = createPool(loadConfig().databaseUrl);
try {
  const counts = await seedDatabase(db, { demoEmail, demoPassword });
  console.log(
    `Seeded ${counts.countries} countries, ${counts.companies} companies, ${counts.contacts} contacts; demo user ${demoEmail.trim().toLowerCase()}.`,
  );
} catch (err) {
  console.error('Seeding failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.end();
}
