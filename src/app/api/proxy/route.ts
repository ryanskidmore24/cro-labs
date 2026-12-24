import { NextRequest, NextResponse } from 'next/server';
import { canEdit, getMemberFromRequest, unauthorized } from '@/lib/auth/member';
import { DomChangesSchema } from '@/lib/experiments/dom-change-schema';
import type { DomChange } from '@/lib/experiments/dom-changes';
import { requestOrigin } from '@/lib/net/request-origin';
import { fetchPublicPage, UnsafeUrlError } from '@/lib/net/safe-fetch';
import { readStoreAccess } from '@/lib/net/store-access';

/**
 * Serves a copy of a store page to the visual builder.
 *
 * The page is someone else's code on our domain, so every response carries a
 * `sandbox` policy without `allow-same-origin`. The browser then treats the
 * page as a separate, anonymous site: its scripts run, but can't read this
 * app's cookies, call its API as the user, or reach the builder around it.
 */
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "sandbox allow-scripts allow-forms; frame-ancestors 'self'",
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

type Mode = 'edit' | 'preview' | 'raw';

/** GET /api/proxy?url=…[&raw=1]: the page to edit, or its plain HTML. */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  return servePage(req, params.get('url'), params.get('raw') === '1' ? 'raw' : 'edit');
}

/** POST /api/proxy (form: url, changes): a preview with the changes applied. */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const url = form?.get('url');
  let changes: unknown = null;
  try {
    changes = JSON.parse(String(form?.get('changes') ?? '[]'));
  } catch {
    // handled by the schema below
  }
  const parsed = DomChangesSchema.safeParse(changes);
  if (typeof url !== 'string' || !parsed.success) {
    return NextResponse.json({ error: 'Invalid preview request' }, { status: 400 });
  }
  return servePage(req, url, 'preview', parsed.data);
}

async function servePage(req: NextRequest, target: string | null, mode: Mode, changes?: DomChange[]) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return errorPage('Your role is view-only.', 403);
  if (!target) return errorPage('No page address was given.', 400);

  let page;
  try {
    page = await fetchPublicPage(target, readStoreAccess(req));
  } catch (err) {
    if (err instanceof UnsafeUrlError) return errorPage(err.message, 400);
    console.error('Proxy fetch error:', err);
    return errorPage('The page could not be loaded.', 502);
  }
  if (page.locked) return errorPage('This store is locked with a password.', 423, 'store-locked');
  if (page.status >= 400) return errorPage(`The store answered with an error (${page.status}).`, 502);

  const html = absolutizeUrls(page.html, page.url);
  if (mode === 'raw') return new NextResponse(html, { headers: PAGE_HEADERS });

  const script = new URL('/editor-frame.js', requestOrigin(req)).href;
  const injected =
    (changes ? `<script type="application/json" id="cro-initial-changes">${escapeForScript(changes)}</script>` : '') +
    `<script src="${script}" data-mode="${mode}"></script>`;
  const end = html.toLowerCase().lastIndexOf('</body>');
  const body = end === -1 ? html + injected : html.slice(0, end) + injected + html.slice(end);
  return new NextResponse(body, { headers: PAGE_HEADERS });
}

function absolutizeUrls(html: string, url: URL): string {
  const { origin } = url;
  const out = html
    // The store's own policy would block the editor script
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, '')
    .replace(/((?:src|href|action)\s*=\s*["'])\/(?!\/)/gi, (_, before: string) => `${before}${origin}/`)
    .replace(/(url\(\s*["']?)\/(?!\/)/gi, (_, before: string) => `${before}${origin}/`);
  if (/<base\b/i.test(out)) return out;
  return out.replace(/<head[^>]*>/i, (head) => `${head}\n<base href="${escapeHtml(url.href)}">`);
}

/** JSON that can't close the <script> tag it sits in. */
function escapeForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function errorPage(message: string, status: number, tellBuilder?: 'store-locked') {
  const script = tellBuilder ? `<script>parent.postMessage({ type: '${tellBuilder}' }, '*')</script>` : '';
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><p style="font:16px system-ui;padding:32px;color:#374151">${escapeHtml(message)}</p>${script}`,
    { status, headers: PAGE_HEADERS },
  );
}
