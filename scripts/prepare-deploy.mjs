/**
 * Runs before the build on Vercel. For the live site it checks the settings and
 * brings the database up to date. If anything is wrong it stops the build, and
 * the version that is live now stays live.
 *
 * Previews skip all of it, so a branch can never change the live database.
 */
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

const REQUIRED = {
  DATABASE_URL: 'the database, through the connection pooler',
  DIRECT_URL: 'the same database, without the pooler. A database added through Vercel fills in DATABASE_URL_UNPOOLED, which works too',
  JWT_SECRET: 'signs sign-ins. Create with: openssl rand -base64 48',
  TOKEN_ENCRYPTION_KEY: 'encrypts store connections. Create with: openssl rand -base64 32',
  NEXT_PUBLIC_APP_URL: 'the public address of this app, without a slash at the end',
};

export function settingProblems(env) {
  const problems = Object.entries(REQUIRED).filter(([name]) => !env[name]).map(([name, use]) => `${name} is missing: ${use}`);
  if (env.TOKEN_ENCRYPTION_KEY && Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'base64').length !== 32) {
    problems.push('TOKEN_ENCRYPTION_KEY must be 32 random bytes. Create it with: openssl rand -base64 32');
  }
  const app = env.NEXT_PUBLIC_APP_URL;
  if (app && !/^https:\/\/[^/]+$/.test(app)) problems.push('NEXT_PUBLIC_APP_URL must look like https://www.example.com, with no slash at the end');
  return problems;
}

/** True for tables made with `prisma db push`, which have no list of applied migrations. */
export async function needsBaseline(prisma) {
  const [found] = await prisma.$queryRaw`
    SELECT to_regclass('public.organizations') IS NOT NULL AS "tables", to_regclass('public._prisma_migrations') IS NOT NULL AS "history"`;
  return found.tables && !found.history;
}

function stop(lines) {
  console.error(['', 'Deploy stopped. The current version stays live.', ...lines.map((l) => `  - ${l}`), ''].join('\n'));
  process.exit(1);
}

async function main() {
  if (process.env.VERCEL_ENV !== 'production') return console.log('Not the live site: database left alone.');
  // Vercel's own database connection calls it this
  process.env.DIRECT_URL ||= process.env.DATABASE_URL_UNPOOLED ?? '';
  const problems = settingProblems(process.env);
  if (problems.length) stop(problems);
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    console.warn('Warning: RESEND_API_KEY or EMAIL_FROM is missing, so invites and password resets cannot be emailed.');
  }

  const prisma = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  let old;
  try {
    old = await needsBaseline(prisma);
  } catch (err) {
    stop([`The database at DIRECT_URL did not answer (${err.errorCode ?? err.name}).`]);
  } finally {
    await prisma.$disconnect();
  }
  if (old) {
    stop(['This database has tables from an older version and no migration history. Point DATABASE_URL and DIRECT_URL at a new, empty database, or follow "Database changes" in the README.']);
  }
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { stdio: 'inherit' });
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
