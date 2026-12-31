import { redirect } from "next/navigation";
import { Mail } from "lucide-react";
import ConfirmEmailActions from "@/components/shared/ConfirmEmailActions";
import { getSession, isCurrent } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const session = await getSession();
  const user = session && (await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true, emailVerified: true, sessionsValidFrom: true } }));
  if (!user || !isCurrent(session, user)) redirect("/login");
  if (user.emailVerified) redirect("/dashboard");
  const { problem } = await searchParams;

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center mx-auto mb-4">
            <Mail size={24} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Confirm your email</h1>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm">
          {problem === "link" && (
            <p role="alert" className="mb-4 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
              That link no longer works. Send yourself a new one below.
            </p>
          )}
          <p className="text-sm text-gray-600">
            Open the link we emailed to <strong className="break-all text-gray-900">{user.email}</strong> to get into your account. It works for 24 hours. If it isn&apos;t there, check your spam folder.
          </p>
          <ConfirmEmailActions />
        </div>
      </div>
    </div>
  );
}
