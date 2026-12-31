import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { Detail, List, Table } from "@/components/legal/LegalPage";
import { RETENTION_MONTHS } from "@/lib/data/retention";
import { LEGAL_ADDRESS, LEGAL_NAME, SERVICE_PROVIDERS } from "@/lib/legal/details";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy Policy · Conversion Path" };

const link = "text-blue-700 underline";
const email = <Detail value={CONTACT_EMAIL} name="contact email" />;

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={
        <>
          <p>
            Conversion Path helps online stores see where shoppers leave and test changes to their pages. It is run by{" "}
            <Detail value={LEGAL_NAME} name="legal business name" /> (“we”, “us”).
          </p>
          <p><strong>Conversion Path is offered only to businesses in the United States, and we record only shoppers who are in the United States.</strong> It is not meant for people in the European Union, the United Kingdom or anywhere else.</p>
          <p>This policy covers two groups of people, and different rules apply to each:</p>
          <List
            items={[
              <><strong>Customers:</strong> people who visit this website or have a login. We decide how that information is used.</>,
              <><strong>Shoppers:</strong> people who visit a store that uses Conversion Path. The store decides why their information is collected, and we handle it only on the store’s behalf.</>,
            ]}
          />
        </>
      }
      sections={[
        {
          title: "What we collect about customers",
          body: (
            <>
              <List
                items={[
                  <><strong>Your account:</strong> name, email address, workspace name, role, and a scrambled (hashed) form of your password.</>,
                  <><strong>What you add:</strong> tests, page changes, notes, customer feedback you paste in, and questions you ask the AI.</>,
                  <><strong>What you connect:</strong> access keys and reports from the services you link, such as Shopify, Google Analytics, Google Search Console, Google Ads, Meta Ads and Microsoft Clarity.</>,
                  <><strong>Actions:</strong> a record of who launched, paused or ended a test.</>,
                  <><strong>Payments:</strong> your plan and subscription status. Stripe handles the card details.</>,
                  <><strong>Technical logs:</strong> our hosting company records IP addresses and requests for a short time, to run and protect the service.</>,
                ]}
              />
              <p>We use this to provide the service, keep it secure, support you, take payment and meet legal duties. We don’t run ads or analytics trackers on this website.</p>
            </>
          ),
        },
        {
          title: "What we collect about shoppers, for stores",
          body: (
            <>
              <p>When a store installs our script and checkout pixel, we record the following for that store about shoppers in the United States:</p>
              <List
                items={[
                  "a random visitor ID and visit ID",
                  "pages and products viewed, how far a page was scrolled, products and options added to the cart, and when checkout started or a purchase was made",
                  "the type of device (phone, tablet or computer)",
                  "how the visit began: the referring site, campaign tags and the ad. Click IDs from ad platforms are kept only if the store’s settings show that the shopper allows marketing",
                  "which version of a test the shopper saw",
                  "orders: order number, time, total, currency, payment and cancellation status, matched to the visitor ID",
                ]}
              />
              <p>
                <strong>We don’t collect</strong> what shoppers type into forms, and we don’t save their names, email addresses, postal addresses, phone numbers or card details with visits or orders. We don’t store their IP addresses in our database, though our hosting company’s logs can hold them briefly.
              </p>
              <p>
                <strong>Outside the United States,</strong> we don’t record visits, show tests or set cookies. To know where a shopper is, our hosting company looks up the country of the IP address when the page asks for tests, and we don’t store the answer. The lookup can be wrong, for example with a VPN. A store that connects its Shopify account does send us all of its orders, also from abroad, but with the order details listed above only and without a visitor ID.
              </p>
              <p>
                On Shopify stores, the script records nothing until Shopify’s privacy settings for that store say analytics is allowed. Whether that means asking first depends on the store’s settings and the shopper’s location. On other sites there are no such settings to read, so the store must load the script only when it is allowed to.
              </p>
              <p>
                If you are a shopper, the store’s own privacy policy applies. Please send requests about your information to the store. If you write to us, we will pass your request on or help the store answer it.
              </p>
            </>
          ),
        },
        {
          title: "Cookies and browser storage",
          body: (
            <Table
              head={["Where", "Name", "What it does", "How long"]}
              rows={[
                ["This app", "cro_session", "Keeps you signed in", "30 days"],
                ["This app", "Sign-in checks for connected services", "Protects the moment you connect a service", "Minutes"],
                ["Stores", "_cro_vid", "Random visitor ID, so a shopper keeps seeing the same version", "1 year"],
                ["Stores", "_cro_session, _cro_cart", "The current visit, and whether there is a cart to match", "Until cleared, or until consent is withdrawn"],
                ["Stores", "Short-lived session storage", "The list of running tests and an unfinished add to cart", "Until the tab closes"],
              ]}
            />
          ),
        },
        {
          title: "AI",
          body: (
            <>
              <p>Some features send material to an AI provider to get an answer. That material is:</p>
              <List
                items={[
                  "store totals, such as visits, orders, revenue and rates per page, ad or device",
                  "the store’s public page text and ad texts",
                  "search terms from Search Console, and notes and customer feedback that you added. We remove email addresses and phone numbers that we recognize first, but please don’t paste in personal details",
                  "the page element you select in the builder, and the questions you ask",
                ]}
              />
              <p>We don’t send the visit history of single shoppers. We don’t use customer or shopper data to train AI models. Our main provider, Anthropic, states that it doesn’t train its models on data sent through its business service unless a customer agrees to it.</p>
              <p>AI answers can be wrong. The AI can’t launch a test or change your ads or store; a person does that.</p>
            </>
          ),
        },
        {
          title: "Who we share information with",
          body: (
            <>
              <p>We don’t sell personal information, and we don’t share it for advertising across other businesses’ sites. We use these companies to run the service:</p>
              <Table head={["Company", "What for", "When"]} rows={SERVICE_PROVIDERS.map((p) => [p.name, p.use, p.when])} />
              <p>If you connect Shopify, Google, Meta or Microsoft Clarity, we exchange information with them as you asked. On stores that use Clarity, the script adds our visitor and visit IDs and the test version to Clarity’s recordings. In Shopify, it adds our IDs and the ad ID to the cart so that orders can be matched.</p>
              <p>We may also share information if the law requires it, to protect people or our rights, or with a buyer if the business is sold. A buyer would have to honor this policy.</p>
            </>
          ),
        },
        {
          title: "Information from Google",
          body: (
            <p>
              If you connect Google Analytics, Search Console or Google Ads, we use that information only to show you reports, find where shoppers leave and suggest tests for your store. Conversion Path’s use and transfer of information received from Google APIs adheres to the{" "}
              <a href="https://developers.google.com/terms/api-services-user-data-policy" className={link}>Google API Services User Data Policy</a>, including the Limited Use requirements. You can disconnect Google at any time under Integrations or in your Google account.
            </p>
          ),
        },
        {
          title: "How long we keep it",
          body: (
            <List
              items={[
                <><strong>Shoppers’ visits and orders:</strong> {RETENTION_MONTHS} months, then deleted automatically. Totals of finished tests stay, without anything about single shoppers.</>,
                <><strong>Connected services:</strong> we delete the access keys when you disconnect. Notes, tests and store reports stay until you delete them or the workspace.</>,
                <><strong>Your account:</strong> until you delete it. The owner can delete the workspace, and every other member their own login, under Settings.</>,
                <><strong>Backups:</strong> deleted information can remain in backups for up to 30 days.</>,
                <><strong>Payment records:</strong> we and Stripe keep these as long as tax and accounting rules require.</>,
              ]}
            />
          ),
        },
        {
          title: "Your choices and rights",
          body: (
            <>
              <p>
                Depending on the state you live in, you may have the right to see, correct, delete or receive a copy of your information, to object to or limit its use, and to complain to your state’s attorney general or privacy regulator. We don’t treat anyone worse for using these rights. Write to {email}. We will confirm who you are and answer within the time the law gives us, normally 45 days. If we say no, you can ask us to look at it again.
              </p>
            </>
          ),
        },
        {
          title: "Security and location",
          body: (
            <>
              <p>Connections are encrypted. Access keys for connected services are also encrypted in the database, passwords are stored only in hashed form, and each workspace can reach only its own data. No service can promise perfect security. If a breach affects your information, we will tell you as the law requires.</p>
              <p>We are based in the United States and process information there.</p>
            </>
          ),
        },
        {
          title: "Children",
          body: <p>Conversion Path is for businesses. Nobody under 18 may have an account, and we don’t knowingly collect information from children under 13.</p>,
        },
        {
          title: "Changes and contact",
          body: (
            <>
              <p>If we change this policy in a way that matters, we will tell customers by email or in the app before it takes effect.</p>
              <p>
                <Detail value={LEGAL_NAME} name="legal business name" />, <Detail value={LEGAL_ADDRESS} name="postal address" />, {email}.
              </p>
              <p>Stores: see also our <Link href="/dpa" className={link}>Data Processing Agreement</Link>.</p>
            </>
          ),
        },
      ]}
    />
  );
}
