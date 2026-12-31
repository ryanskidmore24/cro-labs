import { redirect } from "next/navigation";
import { getMember } from "@/lib/auth/member";
import DashboardLayout from "./DashboardLayout";

/** Around every page that needs an account with a confirmed email address. */
export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  if (!(await getMember())) redirect("/login");
  return <DashboardLayout>{children}</DashboardLayout>;
}
