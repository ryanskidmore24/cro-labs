/** The API tests wipe their database, so refuse to run against anything not named as a test one. */
export function testDatabaseUrl(): string {
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/cro_test';
  const name = new URL(url).pathname.slice(1);
  if (!/test/i.test(name)) {
    throw new Error(`TEST_DATABASE_URL must point at a database with "test" in its name, got "${name}".`);
  }
  return url;
}
