/**
 * The code a store pastes into Shopify under Settings → Customer events. It runs
 * at checkout, where the storefront script can't, and says which session started
 * a checkout or placed an order. It sends no amounts and no customer details.
 *
 * It reads the session that snippets/cro-snippet.ts stored, which only exists
 * if the visitor allowed analytics.
 */
export function checkoutPixel(publicKey: string, appUrl: string): string {
  return `// Conversion Path checkout pixel
let allowed = init.customerPrivacy.analyticsProcessingAllowed;
api.customerPrivacy.subscribe('visitorConsentCollected', (event) => {
  allowed = event.customerPrivacy.analyticsProcessingAllowed;
});

async function send(type, key, data) {
  if (!allowed) return;
  const saved = JSON.parse((await browser.localStorage.getItem('_cro_session')) || 'null');
  if (!saved) return;
  fetch(${JSON.stringify(`${appUrl}/api/collect`)}, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    keepalive: true,
    body: JSON.stringify({
      key: ${JSON.stringify(publicKey)},
      visitorId: saved.visitorId,
      session: {
        id: saved.id,
        device: saved.device,
        landing: saved.landing,
        age: Math.min(Math.max(0, Date.now() - saved.startedAt), 86400000),
      },
      events: [{ type, key, data, age: 0 }],
    }),
  });
}

analytics.subscribe('checkout_started', (event) => {
  send('CHECKOUT_START', 'checkout-' + event.data.checkout.token, {});
});

analytics.subscribe('checkout_completed', (event) => {
  const order = event.data.checkout.order;
  const orderId = String((order && order.id) || '').split('/').pop();
  if (orderId) send('PURCHASE', 'purchase', { orderId });
});
`;
}
