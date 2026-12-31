import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canEdit, getMember } from "@/lib/auth/member";
import type { DomChange } from "@/lib/experiments/dom-changes";
import { computeTestResults, dailyConverters, saveTestResults, type FinalResults } from "@/lib/stats";
import { progress, rulesFor } from "@/lib/stats/rules";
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
      organization: { select: { resultRules: true } },
    },
  });
  if (!test) return notFound();

  const live = test.status === "RUNNING" || test.status === "PAUSED";
  const kept = live ? null : (test.finalResults as unknown as FinalResults | null);
  const results = !test.startedAt ? null : kept ? kept.summary : live ? await saveTestResults(test.id) : await computeTestResults(test.id);

  const rules = rulesFor(test.resultRules, test.organization.resultRules);

  return (
    <TestDetailClient
      rules={{ current: rules, own: test.resultRules !== null, workspace: rulesFor(null, test.organization.resultRules) }}
      progress={progress(rules, test, results?.variants ?? [])}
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
      daily={kept ? kept.daily : results ? await dailyConverters(test.id, results.conversionMetric) : []}
      canEdit={canEdit(session)}
    />
  );
}
