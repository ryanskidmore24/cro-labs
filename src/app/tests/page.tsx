import { TestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getMember } from "@/lib/auth/member";
import { bestResult, refreshRunningResults } from "@/lib/stats";
import { redirect } from "next/navigation";
import TestRow from "@/components/dashboard/TestRow";
import { daysRunning } from "@/components/tests/status";
import Link from "next/link";
import { Plus } from "lucide-react";

interface Props {
  searchParams: Promise<{ status?: string; kpi?: string; device?: string }>;
}

export default async function TestsPage({ searchParams }: Props) {
  const session = await getMember();
  if (!session) redirect("/login");

  const params = await searchParams;
  const statusFilter = params.status && params.status in TestStatus ? (params.status as TestStatus) : undefined;

  await refreshRunningResults(session.orgId);

  const tests = await prisma.test.findMany({
    where: {
      organizationId: session.orgId,
      ...(statusFilter ? { status: statusFilter } : {}),
    },
    include: {
      results: true,
      owner: { select: { name: true } },
      organization: { select: { resultRules: true } },
    },
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
  });

  const statuses = ["ALL", "DRAFT", "QUEUED", "RUNNING", "PAUSED", "COMPLETED", "SHIPPED", "ARCHIVED"];

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Tests</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Manage your experimentation backlog
          </p>
        </div>
        <Link
          href="/tests/new"
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
        >
          <Plus size={16} /> New Test
        </Link>
      </div>

      {/* Status Tabs */}
      <div className="flex gap-1 mb-4 bg-gray-100 rounded-lg p-1 w-fit max-w-full overflow-x-auto">
        {statuses.map((s) => {
          const isActive = s === "ALL" ? !statusFilter : statusFilter === s;
          return (
            <Link
              key={s}
              href={s === "ALL" ? "/tests" : `/tests?status=${s}`}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                isActive
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              {s.charAt(0) + s.slice(1).toLowerCase()}
            </Link>
          );
        })}
      </div>

      {/* Test Table */}
      <div className="bg-white rounded-lg border border-gray-200">
        {tests.length > 0 ? (
          <div className="max-lg:min-h-56 max-lg:overflow-x-auto"><table className="w-full">
            <thead>
              <tr className="text-xs text-gray-500 uppercase tracking-wider border-b border-gray-100">
                <th className="text-left py-3 px-4">Test</th>
                <th className="text-left py-3 px-4">Status</th>
                <th className="text-left py-3 px-4">Primary KPI</th>
                <th className="text-left py-3 px-4">Probability</th>
                <th className="text-left py-3 px-4">Lift</th>
                <th className="text-left py-3 px-4">Duration</th>
                <th className="py-3 px-4"></th>
              </tr>
            </thead>
            <tbody>
              {tests.map((test) => {
                const r = bestResult(test, test.organization.resultRules);
                return (
                  <TestRow
                    key={test.id}
                    id={test.id}
                    name={test.name}
                    status={test.status}
                    primaryKpi={test.primaryKpi}
                    probability={r?.bayesianProbability ?? undefined}
                    revenueLift={r?.liftPercent ?? undefined}
                    days={daysRunning(test)}
                    targetUrl={test.targetUrl ?? undefined}
                  />
                );
              })}
            </tbody>
          </table></div>
        ) : (
          <div className="p-12 text-center">
            <p className="text-gray-500 mb-3">
              {statusFilter
                ? `No ${statusFilter.toLowerCase()} tests`
                : "No tests yet"}
            </p>
            <Link
              href="/tests/new"
              className="text-sm text-blue-600 hover:underline"
            >
              Create your first test
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
