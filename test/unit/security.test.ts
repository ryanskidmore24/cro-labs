import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { safeRedirectPath } from '@/lib/auth/redirect';
import { decryptSecret, encryptSecret } from '@/lib/crypto/secrets';
import { parseShopDomain } from '@/lib/integrations/shopify-domain';
import { fetchPublicPage, isPublicAddress, UnsafeUrlError } from '@/lib/net/safe-fetch';

describe('stored tokens', () => {
  it('are unreadable at rest and tied to their account', () => {
    const stored = encryptSecret('shpat_secret', 'org-1:SHOPIFY');
    expect(stored).not.toContain('shpat_secret');
    expect(encryptSecret('shpat_secret', 'org-1:SHOPIFY')).not.toBe(stored);
    expect(decryptSecret(stored, 'org-1:SHOPIFY')).toBe('shpat_secret');
    expect(() => decryptSecret(stored, 'org-2:SHOPIFY')).toThrow();
    expect(() => decryptSecret('shpat_plain', 'org-1:SHOPIFY')).toThrow(/not encrypted/);
  });
});

describe('addresses people type in', () => {
  it('only accepts real Shopify store domains', () => {
    expect(parseShopDomain(' My-Store.myshopify.com ')).toBe('my-store.myshopify.com');
    for (const bad of ['evil.com', 'evil.com/x.myshopify.com', 'a.myshopify.com.evil.com', 'evil.com#.myshopify.com', 'x@a.myshopify.com', '', null]) {
      expect(parseShopDomain(bad), String(bad)).toBeNull();
    }
  });

  it('only redirects within this site after signing in', () => {
    expect(safeRedirectPath('/invite?token=1')).toBe('/invite?token=1');
    for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com', 'javascript:alert(1)', '', null]) {
      expect(safeRedirectPath(bad), String(bad)).toBe('/dashboard');
    }
  });
});

describe('fetching pages for the builder', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '64:ff9b::a00:1', '2002:7f00:1::',
  ])('treats %s as private', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['23.227.38.65', '8.8.8.8', '2606:4700::1111'])('treats %s as public', (ip) => expect(isPublicAddress(ip)).toBe(true));

  let server: http.Server;
  let hits = 0;
  beforeAll(async () => {
    server = http.createServer((_, res) => {
      hits++;
      res.end('secret');
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  });
  afterAll(() => server.close());

  it('never connects to this machine, however the address is written', async () => {
    const { port } = server.address() as AddressInfo;
    for (const host of ['127.0.0.1', 'localhost', '2130706433', '0x7f.1', '[::ffff:127.0.0.1]']) {
      await expect(fetchPublicPage(`http://${host}:${port}/`), host).rejects.toThrow(UnsafeUrlError);
    }
    expect(hits).toBe(0);
  });

  it('refuses anything but plain web addresses', async () => {
    for (const url of ['file:///etc/passwd', 'ftp://example.com', 'http://user:pass@example.com', 'nonsense']) {
      await expect(fetchPublicPage(url), url).rejects.toThrow(UnsafeUrlError);
    }
  });
});
