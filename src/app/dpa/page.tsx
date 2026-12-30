import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { Detail, List, Table } from "@/components/legal/LegalPage";
import { RETENTION_MONTHS } from "@/lib/data/retention";
import { LEGAL_NAME, SERVICE_PROVIDERS } from "@/lib/legal/details";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = { title: "Data Processing Agreement · Conversion Path" };

const link = "text-blue-700 underline";

export default function DpaPage() {
  return (
    <LegalPage
      title="Data Processing Agreement"
      intro={
        <>
          <p>
            This agreement is between <Detail value={LEGAL_NAME} name="legal business name" /> (“we”) and the customer that uses Conversion Path (“you”). It is part of the <Link href="/terms" className={link}>Terms of Service</Link> and covers personal information about your shoppers that we handle for you (“shopper data”). For shopper data it wins over the Terms.
          </p>
          <p>“Privacy law” means the laws on personal information that apply to shopper data, such as the California Consumer Privacy Act (CCPA), other US state laws, and the GDPR in the EU and UK. Words such as controller, processor, service provider, business purpose, sell and share have the meaning those laws give them.</p>
        </>
      }
      sections={[
        {
          title: "Roles",
          body: <p>You are the controller (or “business”) and we are your processor (or “service provider”). If you act for a client, the client is the controller, and you confirm that it allows you to use us. Each of us follows the privacy law that applies to it.</p>,
        },
        {
          title: "What we do with shopper data",
          body: (
            <Table
              head={["Topic", "Details"]}
              rows={[
                ["Purpose", "Measuring visits, orders and ads on your store, finding where shoppers leave, showing and measuring tests, and keeping the service working and secure"],
                ["People", "Visitors to and customers of your store"],
                ["Data", "Random visitor and visit IDs, pages and products viewed, scrolling, cart and checkout steps, device type, referring site, campaign tags, ad and click IDs, test version, and orders (number, time, total, currency and status)"],
                ["Not included", "Names, contact details, card details, and what shoppers type into forms. You agree not to send us these or sensitive data"],
                ["How long", `While you use the service. Visits and orders are deleted after ${RETENTION_MONTHS} months, or when you delete your workspace`],
                ["Where", "United States"],
              ]}
            />
          ),
        },
        {
          title: "Our promises",
          body: (
            <>
              <p>We will:</p>
              <List
                items={[
                  "use shopper data only for the purposes above and on your documented instructions. The Terms, this agreement and your settings in the app are those instructions",
                  "not sell or share shopper data",
                  "not keep, use or disclose it for any other purpose, including another commercial purpose, or outside our direct relationship with you, unless privacy law allows it",
                  "not combine it with personal information from other sources, unless privacy law allows a service provider to do so",
                  "not use it to train AI models",
                  "make sure that everyone who can reach it must keep it confidential",
                  "comply with the privacy law that applies to us and give shopper data the level of protection it requires",
                  "tell you if we think an instruction breaks privacy law, and tell you within five business days if we can no longer meet our duties under it",
                ]}
              />
              <p>You may take reasonable and appropriate steps to make sure that we use shopper data in line with your duties. After giving us notice, you may also take reasonable and appropriate steps to stop and fix any unauthorized use.</p>
            </>
          ),
        },
        {
          title: "Your promises",
          body: <p>You will give shoppers the notices and get the consent that the law requires, including for cookies, ad IDs, session recording and wiretapping laws, and you will have the right to give us shopper data. On sites other than Shopify, you will load the script only where it is allowed.</p>,
        },
        {
          title: "Security",
          body: (
            <>
              <p>We protect shopper data with measures that fit the risk. At present these include:</p>
              <List
                items={[
                  "encrypted connections, and extra encryption (AES-256-GCM) of the access keys to your connected services",
                  "separate data for each workspace, checked on every request, with roles that limit who can change things",
                  "passwords stored only in hashed form (scrypt)",
                  "collecting little: no names, contact details or typed text with visits and orders",
                  "automatic deletion of old data",
                ]}
              />
              <p>We may change these measures but not weaken the overall protection.</p>
            </>
          ),
        },
        {
          title: "Data breaches",
          body: <p>If we confirm a breach of shopper data, we will tell you without undue delay and within 72 hours. We will say what we know about what happened, which data and roughly how many people are affected, and what we are doing, and we will update you as we learn more. Telling you is not admitting fault.</p>,
        },
        {
          title: "Requests from shoppers and authorities",
          body: (
            <>
              <p>If a shopper asks you to see or delete their data, send us their order number or visitor ID and we will help you answer in time. We can’t find a shopper by name or email address, because we don’t hold those. If a shopper writes to us directly, we will pass it on to you.</p>
              <p>We will also give you reasonable help with risk assessments and questions from regulators. If an authority demands shopper data from us, we will tell you first unless the law forbids it.</p>
            </>
          ),
        },
        {
          title: "Companies that help us",
          body: (
            <>
              <p>You allow us to use the companies below. Each must protect shopper data under a written contract at least as strictly as this agreement requires, and we are responsible for what they do.</p>
              <Table head={["Company", "What for", "When"]} rows={SERVICE_PROVIDERS.filter((p) => !["Stripe", "Resend"].includes(p.name)).map((p) => [p.name, p.use, p.when])} />
              <p>The AI companies receive store totals and texts, not the visit history of single shoppers. We will tell you by email or in the app at least 14 days before we add or replace a company. If you have a good privacy reason to object and we can’t solve it, you may cancel and get back what you paid for the unused time.</p>
              <p>Shopify, Google, Meta, Microsoft and other services you connect are your own providers, not ours.</p>
            </>
          ),
        },
        {
          title: "Transfers from Europe and the UK",
          body: (
            <>
              <p>Shopper data is processed in the United States. Where the GDPR restricts that transfer, the European Commission’s Standard Contractual Clauses (Decision 2021/914) apply and are part of this agreement:</p>
              <List
                items={[
                  "Module 2 applies if you are the controller, and Module 3 if you are a processor",
                  "the optional docking clause applies, and the optional wording on independent dispute bodies doesn’t",
                  "we may add companies with general permission, on the notice given above",
                  "Irish law and Irish courts apply, and the supervisory authority is the one responsible for you",
                  "the tables and lists in this agreement fill in the annexes",
                ]}
              />
              <p>For the UK, the UK International Data Transfer Addendum applies as well, and for Switzerland the clauses are read to fit Swiss law.</p>
            </>
          ),
        },
        {
          title: "Checks",
          body: <p>On request, we will give you the information you need to show that we keep to this agreement, and answer reasonable written questions about security. If that is not enough, or a regulator requires it, you or an independent auditor bound to confidentiality may do an audit once a year, with 30 days’ notice, in working hours, at your cost and without access to other customers’ data.</p>,
        },
        {
          title: "When it ends",
          body: <p>When you delete your workspace, we delete its shopper data right away. Copies in backups disappear within 30 days. Before that, we will give you a copy of your shopper data if you ask. We may keep what the law requires us to keep, and this agreement protects it for as long as we do.</p>,
        },
        {
          title: "Liability and contact",
          body: (
            <>
              <p>The limits on liability in the Terms apply to this agreement, except where privacy law or the Standard Contractual Clauses don’t allow it.</p>
              <p>Privacy questions: <Detail value={CONTACT_EMAIL} name="contact email" />. If your business needs a signed copy, write to the same address.</p>
            </>
          ),
        },
      ]}
    />
  );
}
