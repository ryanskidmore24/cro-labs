/** Public address of this app, without a trailing slash. */
export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://conversionpathdigital.com').replace(/\/+$/, '');

/** Shown wherever visitors can get in touch. While it is not set, contact links are hidden. */
export const CONTACT_EMAIL: string | null = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;
