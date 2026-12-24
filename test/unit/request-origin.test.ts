import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { requestOrigin } from '@/lib/net/request-origin';

const origin = (url: string, headers: Record<string, string> = {}) => requestOrigin(new NextRequest(url, { headers }));

describe('requestOrigin', () => {
  it('uses the public address when the app runs behind a proxy', () => {
    const internal = 'https://localhost:10000/api/proxy';
    expect(origin(internal, { host: 'app.example.com', 'x-forwarded-proto': 'https' })).toBe('https://app.example.com');
    expect(
      origin(internal, { host: '10.0.0.5:10000', 'x-forwarded-host': 'app.example.com', 'x-forwarded-proto': 'https,http' }),
    ).toBe('https://app.example.com');
  });

  it('keeps the port in local development', () => {
    expect(origin('http://localhost:3000/x', { host: 'localhost:3000' })).toBe('http://localhost:3000');
  });

  it('falls back to the request address when the headers make no sense', () => {
    expect(origin('http://localhost:3000/x')).toBe('http://localhost:3000');
    expect(origin('http://localhost:3000/x', { host: 'a b"<' })).toBe('http://localhost:3000');
    expect(origin('http://localhost:3000/x', { host: 'a.com', 'x-forwarded-proto': 'javascript' })).toBe('http://localhost:3000');
  });
});
