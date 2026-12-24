import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canEdit, getMember } from "@/lib/auth/member";
import type { DomChange } from "@/lib/experiments/dom-changes";
import { computeTestResults, saveTestResults } from "@/lib/stats";
import TestDetailClient from "./TestDetailClient";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function TestDetailPage({ params }: Props) {
  const session = await getMember();
  if (!session) redirect("/login");

  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return notFound();

  const test = await prisma.test.findFirst({
    where: { id: id.data, organizationId: session.orgId },
    include: {
      variants: { orderBy: [{ isControl: "desc" }, { createdAt: "asc" }, { id: "asc" }] },
      owner: { select: { name: true } },
    },
  });
  if (!test) return notFound();

  const live = test.status === "RUNNING" || test.status === "PAUSED";
  const results = !test.startedAt ? null : live ? await saveTestResults(test.id) : await computeTestResults(test.id);

  return (
    <TestDetailClient
      test={{
        id: test.id,
        name: test.name,
        status: test.status,
        targetUrl: test.targetUrl ?? "",
        hypothesis: test.hypothesis,
        primaryKpi: test.primaryKpi,
        deviceTarget: test.deviceTarget,
        trafficPercent: test.trafficPercent,
        effortEstimate: test.effortEstimate,
        ownerName: test.owner?.name ?? null,
        createdAt: test.createdAt.toISOString(),
        startedAt: test.startedAt?.toISOString() ?? null,
        endedAt: test.endedAt?.toISOString() ?? null,
        variants: test.variants.map((v) => ({
          id: v.id,
          name: v.name,
          isControl: v.isControl,
          trafficWeight: v.trafficWeight,
          changes: ((v.domChanges ?? []) as unknown as DomChange[]).map(({ action, selector }) => ({ action, selector })),
        })),
      }}
      results={results}
      daily={results ? await dailyConverters(test.id) : []}
      canEdit={canEdit(session)}
    />
  );
}

/** New converting visitors per day: each visitor counts once, on the day they first converted. */
function dailyConverters(testId: string) {
  return prisma.$queryRaw<Array<{ day: string; variantId: string; visitors: number }>>`
    SELECT to_char(first_at, 'YYYY-MM-DD') AS "day", variant_id::text AS "variantId", COUNT(*)::int AS "visitors"
    FROM (
      SELECT variant_id, visitor_id, MIN(created_at) AS first_at
      FROM test_events
      WHERE test_id = ${testId}::uuid AND event_type = 'CONVERSION'
      GROUP BY variant_id, visitor_id
    ) firsts
    GROUP BY 1, 2
    ORDER BY 1
  `;
}
