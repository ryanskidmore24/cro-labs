import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { Detail, List } from "@/components/legal/LegalPage";
import { LEGAL_ADDRESS, LEGAL_NAME, LEGAL_STATE } from "@/lib/legal/details";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = { title: "Terms of Service · Conversion Path" };

const link = "text-blue-700 underline";
const state = <Detail value={LEGAL_STATE} name="state" />;
const email = <Detail value={CONTACT_EMAIL} name="contact email" />;

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={
        <>
          <p>
            These terms are a contract between <Detail value={LEGAL_NAME} name="legal business name" /> (“we”, “us”) and the business that uses Conversion Path (“you”). By creating an account you accept them.
          </p>
          <p>If you signed a separate written agreement with us, that agreement wins wherever the two differ.</p>
        </>
      }
      sections={[
        {
          title: "Who can use it",
          body: (
            <>
              <p><strong>Conversion Path is offered only in the United States and its territories.</strong> Your business must be based there. You may not use it for a store that is aimed at people in other countries. If your US store also gets visitors from abroad, we don’t record them or show them tests, so your results cover shoppers in the United States only. You may not try to get around this.</p>
              <p>Conversion Path is for businesses, not for personal or household use. You must be at least 18 and allowed to accept these terms for your business. If you work for a client, such as an agency does, you confirm that the client has given you permission.</p>
              <p>Keep your login safe and your details correct. You are responsible for what people in your workspace do. Tell us right away if you think someone else got in.</p>
            </>
          ),
        },
        {
          title: "What it does",
          body: (
            <>
              <p>Conversion Path records how shoppers use your store, shows where they leave, suggests tests, and shows different versions of a page to different shoppers. We may improve or change features. If we remove something important that you pay for, we will tell you beforehand and you can cancel.</p>
              <p>Features marked as beta, test or preview may not work as expected.</p>
            </>
          ),
        },
        {
          title: "Your store is in your hands",
          body: (
            <>
              <p>You decide what runs on your store. You agree to:</p>
              <List
                items={[
                  "connect only stores, ad accounts and services you are allowed to connect",
                  "check every test on your own store before you launch it, and watch it while it runs",
                  "make sure that prices, claims and offers in your tests are true and legal, and that pages stay usable for people with disabilities",
                  "keep your own copy of your theme and content",
                ]}
              />
              <p>The script runs on your live store and can change how pages look and work. You can stop it at any time by removing it.</p>
            </>
          ),
        },
        {
          title: "Shoppers’ privacy",
          body: (
            <>
              <p>You are responsible for telling your shoppers about tracking and testing on your store and, where the law requires it, for getting their consent before it starts. That includes laws on cookies, session recording and wiretapping. In practice, you must:</p>
              <List
                items={[
                  "have a privacy policy that covers tools like Conversion Path and any recording tool you connect, such as Microsoft Clarity",
                  "set up your store’s privacy settings and cookie banner for the states you sell to",
                  "not send us sensitive information, such as health or financial details, information about children, or shoppers’ names and contact details",
                  "not use Conversion Path on a site directed at children",
                ]}
              />
              <p>The <Link href="/dpa" className={link}>Data Processing Agreement</Link> is part of these terms and covers how we handle shoppers’ information for you.</p>
            </>
          ),
        },
        {
          title: "No promised results",
          body: (
            <>
              <p>Test results are statistics. They depend on your traffic, your store and chance, and a version that wins a test can still perform differently later. Lost orders, revenue and lift shown in the app are estimates. We don’t promise more sales, higher conversion or any other business result.</p>
              <p>AI suggestions can be wrong, incomplete or similar to what others receive. Review them before you use them. Nothing in Conversion Path is legal, tax or financial advice.</p>
            </>
          ),
        },
        {
          title: "Rules for use",
          body: (
            <>
              <p>You may not:</p>
              <List
                items={[
                  "break the law or anyone’s rights, or mislead shoppers",
                  "try to identify single shoppers from the data",
                  "get around limits or security, overload the service, or look at other customers’ data",
                  "copy, resell or reverse engineer the service, or use it to build a competing one",
                  "use it to spread malware or collect passwords or payment details",
                ]}
              />
            </>
          ),
        },
        {
          title: "Other companies’ services",
          body: <p>Shopify, Google, Meta, Microsoft and other services you connect have their own terms, and you must follow them. We don’t control them and are not responsible for their changes, mistakes or downtime. Conversion Path is not made or endorsed by them.</p>,
        },
        {
          title: "Plans and payment",
          body: (
            <List
              items={[
                <>The <Link href="/pricing" className={link}>pricing page</Link> lists plans, prices and limits. Taxes are extra.</>,
                <><strong>Paid plans renew automatically every month</strong> at the current price until you cancel. We charge your payment method at the start of each month.</>,
                "You can cancel at any time under Settings → Billing. Your plan then runs to the end of the month you paid for. If you delete your workspace instead, it ends right away.",
                "We don’t refund part of a month, unless the law requires it or we end your account without a reason on your side.",
                "We will tell you at least 30 days before a price goes up. You can cancel before it does.",
                "If a payment fails, we may move you to the Free plan until it is settled.",
              ]}
            />
          ),
        },
        {
          title: "Who owns what",
          body: (
            <>
              <p>Your content, your store’s data and your test results are yours. You allow us to host, copy and use them only as needed to provide, secure and support the service for you. We may use totals that can’t identify you, your store or any person to improve Conversion Path.</p>
              <p>The service itself, including its software and design, is ours. If you send us an idea for it, we may use the idea without owing you anything.</p>
              <p>We won’t use your name, logo or results in our marketing without your permission.</p>
            </>
          ),
        },
        {
          title: "Confidentiality",
          body: <p>Each of us may learn things about the other that are plainly confidential, such as your sales figures. Both of us will protect them with reasonable care, use them only for this contract and share them only with people who need them and must also protect them. This doesn’t cover information that is public, already known, independently developed, or that the law requires us to disclose.</p>,
        },
        {
          title: "Ending the contract",
          body: (
            <>
              <p>You can stop at any time by deleting your workspace under Settings. Please also remove the script, the checkout pixel and the app from your store.</p>
              <p>We may pause or end your account if you seriously break these terms, don’t pay, or put the service or other people at risk. Where we can, we will warn you first and give you time to fix it. We may also end the service with 30 days’ notice and will then refund what you paid for the time after it ends.</p>
              <p>Sections that by their nature should continue, such as those on ownership, confidentiality, liability and disputes, stay in force.</p>
            </>
          ),
        },
        {
          title: "No warranties",
          body: <p className="uppercase">The service is provided “as is” and “as available”. As far as the law allows, we make no warranties, express or implied, including of merchantability, fitness for a particular purpose, title and non-infringement, and we don’t warrant that the service will be uninterrupted, secure, accurate or free of errors.</p>,
        },
        {
          title: "Limits on liability",
          body: (
            <>
              <p className="uppercase">As far as the law allows, neither of us is liable to the other for lost profits, revenue, sales, goodwill or data, or for indirect, special, incidental, consequential or punitive damages, even if told they were possible.</p>
              <p className="uppercase">As far as the law allows, each side’s total liability under this contract is limited to the greater of the amount you paid us in the 12 months before the claim arose and 100 US dollars.</p>
              <p>These limits don’t apply to fees you owe, to your duties under “If someone else makes a claim”, to misuse of the other side’s intellectual property, or to liability that the law doesn’t let us limit, such as for fraud.</p>
            </>
          ),
        },
        {
          title: "If someone else makes a claim",
          body: (
            <>
              <p>You will defend us and pay the resulting costs, damages and reasonable legal fees if someone else makes a claim against us because of your store, your content, your tests, missing notices to or consent from your shoppers, or your breach of these terms or the law.</p>
              <p>We will do the same for you if someone claims that Conversion Path itself, used as these terms allow, infringes their copyright, trademark or US patent. If that happens, we may change the service, get the rights to it, or end it and refund what you paid for the unused time. This paragraph is our full responsibility for such claims.</p>
              <p>The side that is claimed against must tell the other quickly, let it lead the defense and help where reasonable. Nobody may agree to a settlement that blames the other side without its consent.</p>
            </>
          ),
        },
        {
          title: "Law and disputes",
          body: (
            <>
              <p>Please write to us first at {email}. Both of us will try to settle a dispute for 30 days before going to court.</p>
              <p>The laws of the State of {state} apply, without its rules on conflicts of law. Disputes go to the state or federal courts in {state}, and both of us accept those courts. Either side may ask any court for urgent protection of its confidential information or intellectual property.</p>
            </>
          ),
        },
        {
          title: "Changes to these terms",
          body: <p>We may update these terms. If a change matters, we will tell you by email or in the app at least 30 days before it applies. If you keep using the service after that, you accept it. If you don’t agree, you can cancel before then.</p>,
        },
        {
          title: "Everything else",
          body: (
            <>
              <p>These terms, the Data Processing Agreement and your plan are the whole agreement on this subject. If a court finds one part invalid, the rest stays. Not enforcing a right doesn’t give it up. You need our written consent to transfer this contract; we may transfer it with a sale of the business. Neither side is responsible for delays outside its reasonable control. We are independent businesses, and nobody else gains rights from this contract.</p>
              <p>
                Legal notices to us go to <Detail value={LEGAL_NAME} name="legal business name" />, <Detail value={LEGAL_ADDRESS} name="postal address" />, with a copy to {email}. Notices to you go to the email address of the workspace owner.
              </p>
            </>
          ),
        },
      ]}
    />
  );
}
