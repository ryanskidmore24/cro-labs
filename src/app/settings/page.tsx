import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Code2, CreditCard, Plug, Radar, Users } from "lucide-react";
import DeleteAccount from "@/components/settings/DeleteAccount";
import WorkspaceNameForm from "@/components/settings/WorkspaceNameForm";
import RulesForm from "@/components/tests/RulesForm";
import { getMember } from "@/lib/auth/member";
import { prisma } from "@/lib/prisma";
import { rulesFor } from "@/lib/stats/rules";

const LINKS = [
  { href: "/settings/snippet", icon: Code2, title: "Snippet", text: "Your key and how to install it on your store" },
  { href: "/settings/tracking", icon: Radar, title: "Tracking", text: "Checkout pixel, ad links and whether data is arriving" },
  { href: "/integrations", icon: Plug, title: "Integrations", text: "Google Analytics, Search Console, Clarity and ad accounts" },
  { href: "/settings/team", icon: Users, title: "Team", text: "Members, roles and invites" },
  { href: "/settings/billing", icon: CreditCard, title: "Billing", text: "Your plan and payment details" },
];

export default async function SettingsPage() {
  const member = await getMember();
  if (!member) redirect("/login");
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: member.orgId }, select: { name: true, resultRules: true } });
  const manages = member.orgRole === "OWNER" || member.orgRole === "ADMIN";

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Settings</h1>
      <WorkspaceNameForm name={org.name} canEdit={manages} />
      <div className="mt-6">
        <RulesForm rules={rulesFor(null, org.resultRules)} canEdit={manages} />
      </div>
      <ul className="mt-6 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
        {LINKS.map(({ href, icon: Icon, title, text }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-4 p-4 hover:bg-gray-50">
              <Icon size={18} className="text-gray-400" />
              <div className="flex-1">
                <p className="text-sm font-medium text-gray-900">{title}</p>
                <p className="text-xs text-gray-500">{text}</p>
              </div>
              <ChevronRight size={16} className="text-gray-400" />
            </Link>
          </li>
        ))}
      </ul>
      {member.orgRole === "OWNER" ? <DeleteAccount what="workspace" confirmWith={org.name} /> : <DeleteAccount what="login" confirmWith={member.email} />}
    </div>
  );
}
