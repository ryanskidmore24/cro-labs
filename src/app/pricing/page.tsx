import Link from "next/link";
import { FlaskConical, CheckCircle2, ArrowRight } from "lucide-react";
import NavBar from "@/components/shared/NavBar";
import { PLANS, SELF_SERVE_PLANS } from "@/lib/billing/plans";
import { CONTACT_EMAIL } from "@/lib/site";
import { showLegal } from "@/lib/legal/details";

const PLAN_KEYS = [...SELF_SERVE_PLANS, ...(CONTACT_EMAIL ? (["ENTERPRISE"] as const) : [])];

const CARDS = PLAN_KEYS.map((key) => {
  const plan = PLANS[key];
  return {
    ...plan,
    visitors: plan.monthlyVisitors
      ? `Up to ${plan.monthlyVisitors.toLocaleString("en-US")} monthly visitors`
      : "Unlimited monthly visitors",
    cta: plan.price === null ? "Contact us" : plan.price === 0 ? "Get started free" : `Choose ${plan.name}`,
    href: plan.price === null ? `mailto:${CONTACT_EMAIL}` : "/signup",
    highlight: key === "PRO",
  };
});

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-white">
      <NavBar />
      <section className="max-w-4xl mx-auto px-6 pt-20 pb-16 text-center">
        <h1 className="text-4xl font-bold text-gray-900 mb-4">Simple, transparent pricing</h1>
        <p className="text-lg text-gray-500">Start free. Upgrade when you need more power.</p>
        <p className="mt-2 text-sm text-gray-500">Available to businesses in the United States.</p>
      </section>
      <section className="max-w-6xl mx-auto px-6 pb-24">
        <div className="grid md:grid-flow-col md:auto-cols-fr gap-5">
          {CARDS.map((plan) => (
            <div key={plan.name} className={`relative bg-white rounded-2xl border p-6 flex flex-col ${plan.highlight ? "border-blue-500 shadow-xl shadow-blue-100" : "border-gray-200"}`}>
              {plan.highlight && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                  <span className="bg-blue-600 text-white text-xs font-semibold px-3 py-1 rounded-full">Most popular</span>
                </div>
              )}
              <div className="mb-6">
                <h2 className="font-bold text-gray-900 text-lg mb-1">{plan.name}</h2>
                <p className="text-xs text-gray-500 mb-3">{plan.description}</p>
                {plan.price === null ? (
                  <div className="text-3xl font-bold text-gray-900">Custom</div>
                ) : (
                  <div><span className="text-3xl font-bold text-gray-900">${plan.price}</span><span className="text-gray-400 text-sm">/month</span></div>
                )}
                <p className="text-xs font-medium text-blue-600 mt-2">{plan.visitors}</p>
              </div>
              <ul className="space-y-2.5 flex-1 mb-5">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-gray-600">
                    <CheckCircle2 size={15} className={`flex-shrink-0 mt-0.5 ${f.startsWith("Everything in") ? "text-blue-400" : "text-green-500"}`} />
                    <span className={f.startsWith("Everything in") ? "font-medium text-gray-700" : ""}>{f}</span>
                  </li>
                ))}
              </ul>
              <div>
                <Link href={plan.href} className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold transition-colors ${plan.highlight ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-gray-200 text-gray-700 hover:bg-gray-50"}`}>
                  {plan.cta} {plan.price !== null && <ArrowRight size={14} />}
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="bg-gray-50 py-20">
        <div className="max-w-3xl mx-auto px-6">
          <h2 className="text-2xl font-bold text-gray-900 text-center mb-10">Frequently asked questions</h2>
          <div className="space-y-6">
            {[
              { q: "Can I switch plans later?", a: "Yes. You can upgrade or downgrade at any time. Upgrades take effect immediately; downgrades at the end of your billing period." },
              { q: "What happens to my data if I downgrade?", a: "Your data is always safe. You keep all your tests and results. You just can't launch another test while you are at your plan's limit." },
              { q: "What happens if I reach my visitor limit?", a: "We email you at 80% and at the limit. After that, new visitors see your normal store, are left out of tests and are not recorded until the 1st of the next month or until you upgrade. Visitors already counted that month carry on as before. Nothing is charged automatically." },
              { q: "Can I try it first?", a: "Yes. The Free plan has no time limit and doesn't need a card." },
              { q: "What does the snippet store about visitors?", a: "A random visitor ID in a first-party cookie, and which test version that visitor saw. It sends this to Conversion Path only. Check whether your store needs cookie consent for it." },
              { q: "Does it work on Shopify?", a: "Yes. Paste the snippet into your theme.liquid file and it runs on every page of your storefront. A second piece of code, pasted into Shopify's Customer events settings, records checkouts and sales. There is no app to install. Tests don't run on Shopify's checkout pages." },
            ].map((faq) => (
              <div key={faq.q} className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="font-medium text-gray-900 mb-2">{faq.q}</p>
                <p className="text-sm text-gray-500">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <footer className="border-t border-gray-100 py-10">
        <div className="max-w-6xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-gray-600"><FlaskConical size={16} /><span className="text-sm font-medium">Conversion Path</span></div>
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-gray-400">
            <Link href="/" className="hover:text-gray-600 transition-colors">Home</Link>
            {CONTACT_EMAIL && (
              <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-gray-600 transition-colors">Contact</a>
            )}
            {showLegal && (
              <>
                <Link href="/privacy" className="hover:text-gray-600 transition-colors">Privacy</Link>
                <Link href="/terms" className="hover:text-gray-600 transition-colors">Terms</Link>
              </>
            )}
            <Link href="/login" className="hover:text-gray-600 transition-colors">Sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
