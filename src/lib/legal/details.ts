import { CONTACT_EMAIL } from '@/lib/site';

/**
 * Who the privacy policy, terms and data agreement are about. While one of these
 * is null, the live site does not publish them; previews show them with the gaps marked.
 * They are settings, so that the address does not stay in this repository's history.
 */
export const LEGAL_NAME = process.env.NEXT_PUBLIC_LEGAL_NAME?.trim() || null; // for example "Example Labs LLC, a Utah limited liability company"
export const LEGAL_STATE = process.env.NEXT_PUBLIC_LEGAL_STATE?.trim() || null; // whose law and courts apply, for example "Utah"
export const LEGAL_ADDRESS = process.env.NEXT_PUBLIC_LEGAL_ADDRESS?.trim() || null; // postal address for legal notices

/** Shown as the effective date. Change it whenever the text changes. */
export const LEGAL_DATE = 'December 31, 2026';

export const legalComplete = !!(LEGAL_NAME && LEGAL_STATE && LEGAL_ADDRESS && CONTACT_EMAIL);

/** Pages, links and "you agree to" lines appear only together. */
export const showLegal = legalComplete || process.env.NEXT_PUBLIC_LIVE_SITE !== 'yes';

export const SERVICE_PROVIDERS: Array<{ name: string; use: string; when: string }> = [
  { name: 'Vercel', use: 'Runs the website and app. Its servers see IP addresses, as any web host does.', when: 'Always' },
  { name: 'Neon', use: 'Stores the database.', when: 'Always' },
  { name: 'Anthropic (Claude)', use: 'Writes test ideas and answers questions, from the material listed under "AI".', when: 'When you use an AI feature' },
  { name: 'Google (Gemini)', use: 'Summarizes reports from the analytics tools you connected.', when: 'Only if this analysis is switched on and you run it' },
  { name: 'Resend', use: 'Sends account emails, such as invites and password resets.', when: 'When we email you' },
  { name: 'Stripe', use: 'Takes payments. We never see your full card number.', when: 'If you buy a paid plan' },
];
