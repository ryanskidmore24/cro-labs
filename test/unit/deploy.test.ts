import { describe, expect, it } from 'vitest';
import { settingProblems } from '../../scripts/prepare-deploy.mjs';

const good = {
  DATABASE_URL: 'postgresql://a', DIRECT_URL: 'postgresql://b', JWT_SECRET: 's',
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), NEXT_PUBLIC_APP_URL: 'https://www.example.com',
};

describe('settings checked before the live site is updated', () => {
  it('accepts complete settings', () => expect(settingProblems(good)).toEqual([]));

  it('names what is missing or wrong, without repeating its value', () => {
    expect(settingProblems({ ...good, DIRECT_URL: '' })[0]).toMatch(/^DIRECT_URL is missing/);
    expect(settingProblems({ ...good, NEXT_PUBLIC_APP_URL: 'https://www.example.com/' })).toHaveLength(1);
    const [problem] = settingProblems({ ...good, TOKEN_ENCRYPTION_KEY: 'c2hvcnQtc2VjcmV0' });
    expect(problem).toMatch(/32 random bytes/);
    expect(problem).not.toContain('c2hvcnQtc2VjcmV0');
  });
});
