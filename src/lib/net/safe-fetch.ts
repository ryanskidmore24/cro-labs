import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

/**
 * Fetches a public web page chosen by a user, without letting them reach
 * anything private: this server, its cloud provider's metadata service, or
 * other machines on its network.
 *
 * The address is checked at the moment of connecting, on every redirect, so a
 * domain that later points somewhere private is caught too.
 */
export class UnsafeUrlError extends Error {}

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, bits, 'ipv4');
}
// Only 2000::/3 is public IPv6. Within it, block ranges that can wrap a private IPv4 address.
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) {
  blocked.addSubnet(net, bits, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

/** Local development stores run on localhost. Never honored in production. */
function allowPrivate(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.ALLOW_PRIVATE_PROXY_TARGETS === '1';
}

const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    if (addresses.length === 0 || (!allowPrivate() && addresses.some((a) => !isPublicAddress(a.address)))) {
      return callback(new UnsafeUrlError('That address is not on the public internet.'), '', 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

function parseUrl(input: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    throw new UnsafeUrlError('That is not a valid web address.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UnsafeUrlError('Only web pages can be loaded.');
  if (url.username || url.password) throw new UnsafeUrlError('Web addresses with a password are not allowed.');
  // A literal IP address skips the DNS lookup, so check it here.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !allowPrivate() && !isPublicAddress(host)) {
    throw new UnsafeUrlError('That address is not on the public internet.');
  }
  return url;
}

const MAX_REDIRECTS = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function send(url: URL, headers: Record<string, string>, signal: AbortSignal, form?: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const method = form === undefined ? 'GET' : 'POST';
    const req = client.request(url, { method, headers, lookup: safeLookup, signal }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) return req.destroy(new Error('The page is too large.'));
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 502, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(form);
  });
}

async function decode(body: Buffer, encoding: string | undefined): Promise<Buffer> {
  const limit = { maxOutputLength: MAX_BYTES };
  switch (encoding) {
    case 'gzip':
      return promisify<Buffer, object, Buffer>(zlib.gunzip)(body, limit);
    case 'br':
      return promisify<Buffer, object, Buffer>(zlib.brotliDecompress)(body, limit);
    default:
      return body;
  }
}

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Encoding': 'gzip, br',
};

/** Lets one store's pages past its password page. */
export interface StoreAccess {
  origin: string;
  cookie: string;
}

/** Shopify sends every page of a locked store here, with a market prefix such as /en-gb on some. */
function isPasswordPage(url: URL): boolean {
  return /^(\/[a-z]{2}(-[a-z]{2})?)?\/password\/?$/i.test(url.pathname);
}

/**
 * Enters a locked store's password, as a visitor would on its password page.
 * Returns null if the store does not accept it.
 */
export async function unlockStore(input: string, password: string): Promise<StoreAccess | null> {
  const { origin } = parseUrl(input);
  const form = new URLSearchParams({ form_type: 'storefront_password', utf8: '✓', password }).toString();
  const res = await send(
    new URL('/password', origin),
    { ...HEADERS, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': String(Buffer.byteLength(form)) },
    AbortSignal.timeout(TIMEOUT_MS),
    form,
  );
  const cookie = (res.headers['set-cookie'] ?? []).map((line) => line.split(';')[0]).join('; ');
  if (!cookie) return null;
  // The store sets cookies either way. What counts is whether they open the door.
  const access = { origin, cookie };
  return (await fetchPublicPage(origin, access)).locked ? null : access;
}

interface Page {
  status: number;
  /** The address after redirects. */
  url: URL;
  html: string;
  /** The store answered with its password page instead. */
  locked: boolean;
}

export async function fetchPublicPage(input: string, access?: StoreAccess | null): Promise<Page> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  let url = parseUrl(input);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers = access?.origin === url.origin ? { ...HEADERS, Cookie: access.cookie } : HEADERS;
    const res = await send(url, headers, signal);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      url = parseUrl(res.headers.location, url);
      continue;
    }
    if (!/^(text\/html|application\/xhtml\+xml)\b/i.test(res.headers['content-type'] ?? '')) {
      throw new UnsafeUrlError('That address is not a web page.');
    }
    const html = (await decode(res.body, res.headers['content-encoding'])).toString('utf8');
    return { status: res.status, url, html, locked: hop > 0 && isPasswordPage(url) };
  }
  throw new UnsafeUrlError('That page redirects too many times.');
}
