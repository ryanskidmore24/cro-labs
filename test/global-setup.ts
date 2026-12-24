import { execFileSync } from 'node:child_process';
import { testDatabaseUrl } from './env';

/** Apply the real migrations to the test database, so they are tested too. */
export default function setup() {
  // `npm run test:unit` needs no database.
  const filters = process.argv.slice(2).filter((a) => a.startsWith('test/'));
  if (filters.length > 0 && filters.every((f) => f.startsWith('test/unit'))) return;

  const url = testDatabaseUrl();
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
