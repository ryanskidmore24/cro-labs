import type { DeviceTarget } from '@prisma/client';
import type { ComponentProp, ComponentTemplate, PropValues } from './types';

/**
 * The components the builder offers. Anything a shopper could take as a fact
 * (offers, reviews, promises) starts empty, so that nothing made up goes live.
 *
 * Scripts read what they need from data attributes and never have text put into
 * them. A theme can redraw the page, and then the whole component is added again.
 */

/** True inside the builder, where clicks select elements. False in the preview and on the store. */
const EDITING = `!!document.querySelector('script[src$="/editor-frame.js"][data-mode="edit"]')`;

const text = (name: string, label: string, placeholder: string, required = true): ComponentProp =>
  ({ name, label, type: 'text', defaultValue: '', placeholder, required });
const color = (name: string, label: string, defaultValue: string): ComponentProp => ({ name, label, type: 'color', defaultValue });

export const isLink = (value: string) => /^(https?:\/\/[^\s/]|\/(?!\/))\S*$/i.test(value);

const BUTTON = 'border:none;border-radius:6px;font-size:16px;font-weight:600;line-height:1.2;cursor:pointer;';

export const CRO_COMPONENTS: ComponentTemplate[] = [
  {
    id: 'sticky-cta',
    name: 'Sticky CTA Bar',
    description: 'A bar at the bottom of the screen on product pages. It appears when the page’s own Add to Cart button is out of view, and adds the size or color the shopper picked. It stays hidden when that is sold out.',
    category: 'conversion',
    device: 'MOBILE',
    placement: 'page-end',
    configurableProps: [
      { ...text('text', 'Button text', 'Add to cart'), defaultValue: 'Add to cart' },
      color('bgColor', 'Background', '#111827'),
      color('btnColor', 'Button color', '#2563eb'),
      color('btnTextColor', 'Button text color', '#ffffff'),
    ],
    buildHTML: (p) => `<div data-cp-part="sticky" style="display:none;position:fixed;bottom:0;left:0;right:0;z-index:9999;background:${p.bgColor};padding:12px 16px calc(12px + env(safe-area-inset-bottom));box-shadow:0 -2px 10px rgba(0,0,0,.15);">
<button type="button" style="${BUTTON}display:block;width:100%;max-width:480px;margin:0 auto;padding:14px 24px;background:${p.btnColor};color:${p.btnTextColor};">${p.text}</button>
</div>
<script>(function(){
var bar=document.currentScript.previousElementSibling,button=bar.querySelector('button'),editing=${EDITING};
function own(){
if(!/\\/products\\//.test(new URL(document.baseURI).pathname))return null;
var scopes=[document.querySelector('main'),document];
for(var s=0;s<scopes.length;s++){
var found=scopes[s]?scopes[s].querySelectorAll('form[action*="/cart/add"] [type="submit"],form[action*="/cart/add"] button:not([type])'):[];
for(var i=0;i<found.length;i++)if(found[i].getClientRects().length&&getComputedStyle(found[i]).visibility!=='hidden')return found[i];
}
return null;
}
function off(b){return b.disabled||b.getAttribute('aria-disabled')==='true';}
function update(){
if(!bar.isConnected){clearInterval(timer);removeEventListener('scroll',update);return;}
var b=own(),r=b&&b.getBoundingClientRect();
var show=b?!off(b)&&(r.bottom<=0||r.top>=innerHeight):false;
if(editing){show=true;if(!b)button.textContent='No Add to Cart button on this page: shoppers won\\'t see this bar';}
bar.style.display=show?'block':'none';
}
button.addEventListener('click',function(){var b=own();if(b&&!off(b))b.click();});
var timer=setInterval(update,500);
addEventListener('scroll',update,{passive:true});
update();
})();</script>`,
  },
  {
    id: 'exit-intent',
    name: 'Exit Intent Overlay',
    description: 'A pop-up with an offer that appears once per visit, when the mouse leaves the top of the page. Phones have no mouse, so it never appears there. Use Preview to see it: it stays hidden while you edit.',
    category: 'conversion',
    device: 'DESKTOP',
    placement: 'page-end',
    configurableProps: [
      text('headline', 'Headline', 'Before you go'),
      text('offer', 'Offer', 'What the shopper gets'),
      { name: 'action', label: 'What the button does', type: 'select', defaultValue: 'Copy a discount code', options: ['Copy a discount code', 'Open a page'] },
      { ...text('target', 'Discount code or page address', 'WELCOME10 or /collections/sale'), help: 'A code must exist in Shopify first.' },
      text('btnText', 'Button text', 'Copy code'),
      color('bgColor', 'Background', '#ffffff'),
      color('btnColor', 'Button color', '#2563eb'),
    ],
    check: (p) => (p.action === 'Open a page' && !isLink(String(p.target)) ? 'The page address must start with https:// or /.' : null),
    buildHTML: (p) => {
      const style = `${BUTTON}display:inline-block;padding:14px 32px;background:${p.btnColor};color:#fff;text-decoration:none;`;
      const link = p.action === 'Open a page';
      return `<div data-cp-part="exit" role="dialog" aria-modal="true" aria-label="${p.headline}" style="display:none;position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.6);align-items:center;justify-content:center;">
<div style="background:${p.bgColor};color:#111827;border-radius:12px;padding:40px;max-width:480px;width:90%;text-align:center;position:relative;box-sizing:border-box;">
<button type="button" data-cp-close aria-label="Close" style="position:absolute;top:8px;right:8px;width:40px;height:40px;background:none;border:none;font-size:24px;line-height:1;color:inherit;cursor:pointer;">&times;</button>
<p style="font-size:24px;font-weight:700;line-height:1.3;margin:0 0 8px;">${p.headline}</p>
<p style="font-size:16px;margin:0 0 20px;">${p.offer}</p>
${link ? `<a href="${p.target}" style="${style}">${p.btnText}</a>` : `<p style="margin:0 0 20px;padding:12px;border:1px dashed #9ca3af;border-radius:6px;font-size:18px;font-weight:700;user-select:all;">${p.target}</p>
<button type="button" data-cp-copy="${p.target}" style="${style}">${p.btnText}</button>`}
</div>
</div>
<script>(function(){
var box=document.currentScript.previousElementSibling,copy=box.querySelector('[data-cp-copy]'),close=box.querySelector('[data-cp-close]'),before=null,key='cp_exit_shown';
if(${EDITING})return;
function seen(){try{return sessionStorage.getItem(key);}catch(e){return null;}}
function hide(){box.style.display='none';document.removeEventListener('keydown',keys);if(before&&before.focus)before.focus();}
function keys(e){if(e.key==='Escape')hide();}
function leave(e){
if(e.relatedTarget||e.clientY>0)return;
document.removeEventListener('mouseout',leave);
if(!box.isConnected||seen())return;
try{sessionStorage.setItem(key,'1');}catch(err){}
before=document.activeElement;box.style.display='flex';close.focus();document.addEventListener('keydown',keys);
}
document.addEventListener('mouseout',leave);
close.addEventListener('click',hide);
box.addEventListener('click',function(e){if(e.target===box)hide();});
if(copy)copy.addEventListener('click',function(){
var code=copy.getAttribute('data-cp-copy');
function done(){copy.textContent='Copied';}
function failed(){copy.textContent='Select the code above to copy it';}
if(navigator.clipboard)navigator.clipboard.writeText(code).then(done,failed);else failed();
});
})();</script>`;
    },
  },
  {
    id: 'trust-badges',
    name: 'Trust Badge Row',
    description: 'A row of up to three short promises, such as free returns or a money-back guarantee. Use only promises the store keeps.',
    category: 'trust',
    device: 'ALL',
    placement: 'selection',
    configurableProps: [
      text('badge1', 'Promise 1', '30-day money back'),
      text('badge2', 'Promise 2', 'Free returns', false),
      text('badge3', 'Promise 3', 'Ships in 1 business day', false),
      color('iconColor', 'Icon color', '#16a34a'),
    ],
    buildHTML: (p) => `<div style="display:flex;gap:12px 24px;justify-content:center;padding:16px;flex-wrap:wrap;">
${[p.badge1, p.badge2, p.badge3].filter(Boolean).map((b) => `<div style="display:flex;align-items:center;gap:8px;font-size:14px;color:#374151;"><svg aria-hidden="true" width="20" height="20" fill="none" stroke="${p.iconColor}" stroke-width="2" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg><span>${b}</span></div>`).join('\n')}
</div>`,
  },
  {
    id: 'countdown-timer',
    name: 'Countdown Timer',
    description: 'A clock that counts down to the end of a real offer. Everyone sees the same end, and the clock disappears when it is reached.',
    category: 'urgency',
    device: 'ALL',
    placement: 'page-start',
    configurableProps: [
      text('headline', 'Text before the clock', 'Sale ends in'),
      { name: 'endsAt', label: 'The offer ends', type: 'datetime', defaultValue: '', required: true, help: 'In your own time zone. End the offer in Shopify at the same time.' },
      color('bgColor', 'Background', '#fef2f2'),
      color('textColor', 'Text color', '#991b1b'),
    ],
    check: (p) => (new Date(String(p.endsAt)).getTime() > Date.now() ? null : 'The end must be in the future.'),
    buildHTML: (p) => `<div data-cp-part="countdown" data-ends="${new Date(String(p.endsAt)).toISOString()}" style="display:none;background:${p.bgColor};padding:12px 24px;text-align:center;font-size:16px;color:${p.textColor};font-weight:600;"><span>${p.headline}</span> <span data-cp-clock style="font-variant-numeric:tabular-nums;white-space:nowrap;"></span></div>
<script>(function(){
var box=document.currentScript.previousElementSibling,clock=box.querySelector('[data-cp-clock]'),ends=Date.parse(box.getAttribute('data-ends')),timer;
function update(){
var s=Math.ceil((ends-Date.now())/1000);
if(!(s>0)||!box.isConnected){box.style.display='none';clearInterval(timer);return;}
var d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);
clock.textContent=(d?d+'d ':'')+(d||h?h+'h ':'')+m+'m '+s%60+'s';
box.style.display='block';
}
timer=setInterval(update,1000);update();
})();</script>`,
  },
  {
    id: 'free-shipping-bar',
    name: 'Free Shipping Bar',
    description: 'A bar with your free shipping offer. It shows the same message to everyone and doesn’t count what is in the cart.',
    category: 'urgency',
    device: 'ALL',
    placement: 'page-start',
    configurableProps: [
      text('message', 'Message', 'Free shipping on orders over $50'),
      color('bgColor', 'Background', '#ecfdf5'),
      color('textColor', 'Text color', '#065f46'),
    ],
    buildHTML: (p) => `<div style="background:${p.bgColor};color:${p.textColor};padding:10px 16px;font-size:14px;font-weight:500;display:flex;align-items:center;justify-content:center;gap:8px;"><svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" style="flex-shrink:0;"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg><span>${p.message}</span></div>`,
  },
  {
    id: 'testimonial-carousel',
    name: 'Customer Review',
    description: 'A block with one customer’s words, name and star rating. Use a real review, and copy it exactly.',
    category: 'social-proof',
    device: 'ALL',
    placement: 'selection',
    configurableProps: [
      text('heading', 'Heading', 'What customers say', false),
      text('quote', 'Review', 'The customer’s own words'),
      text('author', 'Customer', 'First name, city'),
      { name: 'stars', label: 'Stars they gave', type: 'select', defaultValue: '5', options: ['5', '4', '3', '2', '1'] },
      color('bgColor', 'Background', '#f9fafb'),
    ],
    buildHTML: (p) => `<div style="background:${p.bgColor};padding:40px 24px;text-align:center;">
${p.heading ? `<h3 style="font-size:22px;font-weight:700;margin:0 0 24px;color:#111827;">${p.heading}</h3>` : ''}
<div style="max-width:600px;margin:0 auto;padding:24px;background:#fff;border-radius:8px;box-shadow:0 1px 3px rgba(0,0,0,.08);">
<div role="img" aria-label="${p.stars} out of 5 stars" style="color:#b45309;font-size:20px;margin-bottom:12px;">${'★'.repeat(Number(p.stars))}${'☆'.repeat(5 - Number(p.stars))}</div>
<p style="font-size:15px;color:#374151;margin:0 0 12px;">“${p.quote}”</p>
<p style="font-size:13px;color:#6b7280;margin:0;">${p.author}</p>
</div>
</div>`,
  },
  {
    id: 'faq-accordion',
    name: 'FAQ Accordion',
    description: 'Up to three questions with answers that open on click, to remove doubts such as returns and shipping time.',
    category: 'content',
    device: 'ALL',
    placement: 'selection',
    configurableProps: [
      { ...text('heading', 'Heading', 'Frequently asked questions', false), defaultValue: 'Frequently asked questions' },
      text('q1', 'Question 1', 'What is your return policy?'),
      text('a1', 'Answer 1', 'The store’s real policy'),
      text('q2', 'Question 2', 'How long does shipping take?', false),
      text('a2', 'Answer 2', '', false),
      text('q3', 'Question 3', '', false),
      text('a3', 'Answer 3', '', false),
    ],
    check: (p) => ([2, 3].some((n) => !p[`q${n}`] !== !p[`a${n}`]) ? 'Every question needs an answer.' : null),
    buildHTML: (p) => `<div style="max-width:720px;margin:32px auto;padding:0 24px;">
${p.heading ? `<h3 style="font-size:22px;font-weight:700;margin:0 0 16px;">${p.heading}</h3>` : ''}
${[1, 2, 3].filter((n) => p[`q${n}`]).map((n) => `<details style="border-bottom:1px solid #e5e7eb;padding:14px 0;"><summary style="font-size:15px;font-weight:600;cursor:pointer;">${p[`q${n}`]}</summary><p style="font-size:14px;color:#4b5563;margin:10px 0 0;">${p[`a${n}`]}</p></details>`).join('\n')}
</div>`,
  },
  {
    id: 'comparison-table',
    name: 'Comparison Table',
    description: 'A table with up to four things your product offers, and whether the alternative has them too. Name a competitor only for points you can prove.',
    category: 'content',
    device: 'ALL',
    placement: 'selection',
    configurableProps: [
      text('heading', 'Heading', 'How we compare', false),
      text('ours', 'Your product', 'Product name'),
      text('theirs', 'The alternative', 'A competitor or a type of product'),
      ...[1, 2, 3, 4].flatMap((n): ComponentProp[] => [
        text(`point${n}`, `Point ${n}`, n === 1 ? 'Free returns' : '', n === 1),
        { name: `has${n}`, label: `Does the alternative have point ${n} too?`, type: 'boolean', defaultValue: false },
      ]),
    ],
    buildHTML: (p) => {
      const yes = '<span role="img" aria-label="Yes" style="color:#15803d;">&#10003;</span>';
      const no = '<span role="img" aria-label="No" style="color:#b91c1c;">&#10007;</span>';
      const cell = 'padding:10px;text-align:center;';
      return `<div style="max-width:640px;margin:32px auto;padding:0 24px;">
${p.heading ? `<h3 style="font-size:22px;font-weight:700;margin:0 0 16px;text-align:center;">${p.heading}</h3>` : ''}
<table style="width:100%;border-collapse:collapse;font-size:14px;">
<thead><tr style="border-bottom:2px solid #e5e7eb;"><td style="padding:10px;"></td><th scope="col" style="${cell}">${p.ours}</th><th scope="col" style="${cell}color:#6b7280;">${p.theirs}</th></tr></thead>
<tbody>${[1, 2, 3, 4].filter((n) => p[`point${n}`]).map((n) => `<tr style="border-bottom:1px solid #f3f4f6;"><th scope="row" style="padding:10px;text-align:left;font-weight:400;">${p[`point${n}`]}</th><td style="${cell}">${yes}</td><td style="${cell}">${p[`has${n}`] ? yes : no}</td></tr>`).join('')}</tbody>
</table>
</div>`;
    },
  },
  {
    id: 'announcement-banner',
    name: 'Announcement Banner',
    description: 'A banner at the top of the page with a sale, code or announcement. A shopper who closes it doesn’t see it again during that visit.',
    category: 'navigation',
    device: 'ALL',
    placement: 'page-start',
    configurableProps: [
      text('text', 'Text', 'Your announcement'),
      color('bgColor', 'Background', '#1e40af'),
      color('textColor', 'Text color', '#ffffff'),
      { name: 'dismissible', label: 'Shoppers can close it', type: 'boolean', defaultValue: true },
    ],
    buildHTML: (p) => {
      const bar = `background:${p.bgColor};color:${p.textColor};text-align:center;padding:10px 44px;font-size:14px;font-weight:500;position:relative;`;
      if (!p.dismissible) return `<div style="${bar}">${p.text}</div>`;
      return `<div data-cp-part="banner" style="${bar}"><span>${p.text}</span><button type="button" aria-label="Close" style="position:absolute;right:4px;top:50%;transform:translateY(-50%);width:36px;height:36px;background:none;border:none;color:inherit;font-size:20px;line-height:1;cursor:pointer;">&times;</button></div>
<script>(function(){
var bar=document.currentScript.previousElementSibling,key='cp_banner_closed',text=bar.querySelector('span').textContent;
try{if(sessionStorage.getItem(key)===text)bar.style.display='none';}catch(e){}
bar.querySelector('button').addEventListener('click',function(){bar.style.display='none';try{sessionStorage.setItem(key,text);}catch(e){}});
})();</script>`;
    },
  },
];

/** What to offer for a test: parts for its device, and parts that fit every device. */
export const componentsFor = (device: DeviceTarget) => CRO_COMPONENTS.filter((c) => c.device === 'ALL' || c.device === device);

/** Why these values can't be used yet, or null. */
export function problemWith(template: ComponentTemplate, values: PropValues): string | null {
  const empty = template.configurableProps.find((p) => p.required && !String(values[p.name] ?? '').trim());
  return empty ? `Fill in “${empty.label}”.` : template.check?.(values) ?? null;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The component's HTML. Values are plain text: whatever was typed shows up exactly like that. */
export function renderComponent(template: ComponentTemplate, values: PropValues): string {
  return template.buildHTML(
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'string' ? escapeHtml(v.trim()) : v])),
  );
}

/** Where a component goes when it is added: a fixed place, or next to the selected element. */
export function placeFor(template: ComponentTemplate, selected?: string) {
  if (template.placement === 'page-start') return { selector: 'body', position: 'prepend' as const };
  if (template.placement === 'selection' && selected) return { selector: selected, position: 'after' as const };
  return { selector: 'body', position: 'append' as const };
}
