import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextResponse } from 'next/server';
import * as proxy from '@/app/api/proxy/route';
import * as unlock from '@/app/api/proxy/unlock/route';
import { createAccount, request, resetDatabase, type Account } from '../helpers';

/** Answers like a password-protected Shopify store. */
const store = http.createServer((req, res) => {
  const open = /storefront_digest=good/.test(req.headers.cookie ?? '');
  res.setHeader('Content-Type', 'text/html');
  if (req.method === 'POST' && req.url === '/password') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const form = new URLSearchParams(body);
      const ok = form.get('form_type') === 'storefront_password' && form.get('password') === 'open sesame';
      res.setHeader('Set-Cookie', [`storefront_digest=${ok ? 'good' : 'bad'}; path=/; HttpOnly`, 'other=1; path=/']);
      res.writeHead(302, { Location: ok ? '/' : '/password' }).end();
    });
  } else if (req.url === '/password') res.end('<title>Opening soon</title>');
  else if (!open) res.writeHead(302, { Location: '/password' }).end();
  else res.end('<body><h1>Widget</h1></body>');
});

let url: string;
let alice: Account;

beforeAll(async () => {
  await new Promise<void>((resolve) => store.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(store.address() as AddressInfo).port}/products/a`;
  vi.stubEnv('ALLOW_PRIVATE_PROXY_TARGETS', '1');
});
afterAll(() => {
  vi.unstubAllEnvs();
  store.close();
});
beforeEach(async () => {
  await resetDatabase();
  alice = await createAccount('alice');
});

const load = (cookie?: string, target = url) =>
  proxy.GET(request(`/api/proxy?url=${encodeURIComponent(target)}`, { as: alice, cookie }));
const enter = (password: string, as: Account | undefined = alice) =>
  unlock.POST(request('/api/proxy/unlock', { as, json: { url, password } }));

describe('the page to edit', () => {
  it('loads the editing script from the public address when the app runs behind a proxy', async () => {
    const cookie = (await enter('open sesame')).headers.get('set-cookie')!.split(';')[0];
    const req = request(`/api/proxy?url=${encodeURIComponent(url)}`, { as: alice, cookie });
    req.headers.set('x-forwarded-host', 'app.example.com');
    req.headers.set('x-forwarded-proto', 'https');
    expect(await (await proxy.GET(req)).text()).toContain('<script src="https://app.example.com/editor-frame.js"');
  });
});

describe('a store with a password page', () => {
  it('asks for the password instead of showing the password page as the page to edit', async () => {
    const res = await load();
    expect(res.status).toBe(423);
    const html = await res.text();
    expect(html).toContain('store-locked');
    expect(html).not.toContain('Opening soon');
  });

  it('opens with the right password, and only that store', async () => {
    const res = await enter('open sesame');
    expect(res.status).toBe(200);
    const saved = (res as NextResponse).cookies.get('cro_store_access')!;
    expect(saved).toMatchObject({ httpOnly: true, path: '/api/proxy' });
    expect(saved.value).not.toContain('sesame');

    const cookie = `${saved.name}=${encodeURIComponent(saved.value)}`;
    expect(await (await load(cookie)).text()).toContain('<h1>Widget</h1>');
    // Same server under another name: the cookie must not be sent there
    expect((await load(cookie, url.replace('127.0.0.1', 'localhost'))).status).toBe(423);
  });

  it('refuses a wrong password, and anyone who cannot edit', async () => {
    const wrong = await enter('guess');
    expect(wrong.status).toBe(403);
    expect(wrong.headers.get('set-cookie')).toBeNull();
    expect((await enter('open sesame', await createAccount('viewer', { role: 'VIEWER' }))).status).toBe(403);
    expect((await unlock.POST(request('/api/proxy/unlock', { json: { url, password: 'x' } }))).status).toBe(401);
  });
});
