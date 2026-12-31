import { redirect } from "next/navigation";
import { getMember } from "@/lib/auth/member";

export default async function Layout({ children }: { children: React.ReactNode }) {
  if (!(await getMember())) redirect("/login");
  return children;
}
