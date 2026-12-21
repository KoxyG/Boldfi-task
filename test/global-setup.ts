import { execSync } from 'node:child_process';

/** Resets the test database once per E2E run (migrations + seed). Refuses anything not named *_test. */
export default function globalSetup(): void {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Run E2E tests with `npm run test:e2e` (loads .env.test).');
  const { hostname, pathname } = new URL(url);
  const dbName = pathname.replace(/^\//, '');
  if (!['localhost', '127.0.0.1'].includes(hostname)) {
    throw new Error(`Refusing to reset a database on "${hostname}": E2E tests only run against a local database.`);
  }
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to reset database "${dbName}": E2E tests only run against a *_test database.`);
  }
  execSync('npx prisma migrate reset --force', { stdio: 'inherit', env: process.env });
}
