import { getMember } from "@/lib/auth/member";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { SITE_URL } from "@/lib/site";
import SnippetInstallPanel from "@/components/settings/SnippetInstallPanel";

export default async function SnippetSettingsPage() {
  const session = await getMember();
  if (!session) redirect("/login");

  const org = await prisma.organization.findUnique({
    where: { id: session.orgId },
    select: { publicKey: true },
  });

  if (!org) redirect("/login");

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Snippet Installation</h1>
      <p className="text-sm text-gray-500 mb-6">
        Add this snippet to every page of your site to enable A/B testing and event tracking.
      </p>
      <SnippetInstallPanel publicKey={org.publicKey} appUrl={SITE_URL} />
    </div>
  );
}
