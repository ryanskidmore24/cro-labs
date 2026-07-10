import Link from "next/link";
import { FlaskConical, CheckCircle2, ArrowRight } from "lucide-react";
import NavBar from "@/components/shared/NavBar";

const PLANS = [
  { name: "Free", price: 0, description: "Perfect for getting started", visitors: "Up to 5,000 monthly visitors", features: ["1 active test", "1 team seat", "Snippet tracking", "Basic A/B testing", "Community support"], cta: "Get started free", trial: null, href: "/signup" },
  { name: "Starter", price: 29, description: "For small stores finding their footing", visitors: "Up to 20,000 monthly visitors", features: ["Everything in Free", "3 active tests", "20 AI analyses/mo", "Email support"], cta: "Start free trial", trial: "14-day free trial. Cancel any time.", href: "/signup" },
  { name: "Pro", price: 79, description: "For growing ecommerce stores", visitors: "Up to 100,000 monthly visitors", features: ["Everything in Starter", "10 active tests", "3 team seats", "AI hypothesis generation", "GA4 + Search Console", "Microsoft Clarity", "Shopify integration", "Priority support"], cta: "Start free trial", trial: "14-day free trial. Cancel any time.", href: "/signup", highlight: true },
  { name: "Team", price: 199, description: "For serious CRO teams", visitors: "Up to 500,000 monthly visitors", features: ["Everything in Pro", "Unlimited tests", "10 team seats", "Full AI suite (Claude + Gemini)", "Cross-platform analysis", "Custom integrations", "Advanced guardrails", "Dedicated support"], cta: "Start free trial", trial: "14-day free trial. Cancel any time.", href: "/signup" },
  { name: "Enterprise", price: null, description: "For large organizations", visitors: "Unlimited monthly visitors", features: ["Everything in Team", "Unlimited seats", "Custom SLA", "SSO / SAML", "Dedicated success manager", "On-premise option", "Custom contracts"], cta: "Contact us", trial: null, href: "mailto:hello@conversionpath.com" },
];

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-white">
      <NavBar links={[{ label: "Pricing", href: "/pricing" }]} />
      <section className="max-w-4xl mx-auto px-6 pt-20 pb-16 text-center">
        <h1 className="text-4xl font-bold text-gray-900 mb-4">Simple, transparent pricing</h1>
        <p className="text-lg text-gray-500">Start free. Upgrade when you need more power.</p>
      </section>
      <section className="max-w-6xl mx-auto px-6 pb-24">
        <div className="grid md:grid-cols-5 gap-5">
          {PLANS.map((plan) => (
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
                {plan.trial && <p className="text-center text-xs text-gray-400 mt-2">{plan.trial}</p>}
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
              { q: "What happens to my data if I downgrade?", a: "Your data is always safe. If you exceed the free plan limits, you won't lose tests — you just won't be able to create new ones until you upgrade or archive existing ones." },
              { q: "Do you offer a trial?", a: "Yes — sign up for free and use the Free plan indefinitely. Paid plans include a 14-day trial when you first upgrade." },
              { q: "Is the snippet GDPR compliant?", a: "The snippet uses first-party cookies only and doesn't send data to third parties. You control all data stored in your Conversion Path account." },
              { q: "Does it work on Shopify?", a: "Yes. Paste the snippet in your theme.liquid file and it works across all Shopify storefronts. Shopify Plus and custom themes are fully supported." },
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
          <div className="flex gap-6 text-sm text-gray-400">
            <Link href="/" className="hover:text-gray-600 transition-colors">Home</Link>
            <a href="mailto:hello@conversionpath.com" className="hover:text-gray-600 transition-colors">Contact</a>
            <Link href="/login" className="hover:text-gray-600 transition-colors">Sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
