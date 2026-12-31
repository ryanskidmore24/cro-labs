import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canEdit, getMemberFromRequest, viewOnly } from "@/lib/auth/member";
import { aiNotIncluded } from "@/lib/billing/ai";
import { generateHypotheses } from "@/lib/ai/claude-client";

export async function POST(req: NextRequest) {
  const session = await getMemberFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canEdit(session)) return viewOnly();
  const refused = await aiNotIncluded(session.orgId);
  if (refused) return refused;

  try {
    const { signalId } = await req.json();

    const signal = await prisma.frictionSignal.findFirst({
      where: { id: signalId, organizationId: session.orgId },
    });

    if (!signal) {
      return NextResponse.json({ error: "Signal not found" }, { status: 404 });
    }

    const hypotheses = await generateHypotheses({
      storeId: session.orgId,
      pageUrl: signal.pageUrl,
      pageType: "other",
      notes: `${signal.severity} ${signal.signalType}: measured ${signal.metric}, baseline ${signal.baseline}. ${JSON.stringify(signal.metadata ?? {})}`,
    });

    const created = await Promise.all(
      hypotheses.map((h) =>
        prisma.hypothesis.create({
          data: {
            organizationId: session.orgId,
            frictionSignal: h.frictionSignal || signal.signalType,
            suggestedChange: h.suggestedChange,
            predictedKpi: h.predictedKpi || "CVR",
            predictedLift: h.predictedLift,
            confidenceScore: h.confidenceScore,
            effort: h.effort || "MEDIUM",
            aiModel: "CLAUDE",
            evidenceData: { signalId, ...h.evidenceData },
            status: "SUGGESTED",
          },
        }),
      ),
    );

    return NextResponse.json({
      hypotheses: created.map((h) => ({
        id: h.id,
        suggestedChange: h.suggestedChange,
        predictedLift: h.predictedLift,
        effort: h.effort,
      })),
    });
  } catch (e) {
    console.error("Hypothesis generation failed:", e);
    return NextResponse.json({ error: "Test ideas could not be generated. Please try again." }, { status: 500 });
  }
}
