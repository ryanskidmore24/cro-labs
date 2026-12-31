import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { CROEngine } from "@/lib/ai";
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from "@/lib/auth/member";
import { aiNotIncluded } from "@/lib/billing/ai";

/** POST /api/ai/analyze: analyze the signed-in account's own connected data. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const refused = await aiNotIncluded(member.orgId);
  if (refused) return refused;

  const sources = await prisma.integration.count({
    where: {
      organizationId: member.orgId,
      enabled: true,
      type: { in: ["GA4", "SEARCH_CONSOLE", "CLARITY"] },
    },
  });
  if (sources === 0) {
    return NextResponse.json(
      { error: "Connect Google Analytics, Search Console or Clarity first. There is no data to analyze yet." },
      { status: 409 },
    );
  }

  try {
    const { frictionSignals, warnings } = await new CROEngine().runFullAnalysis(member.orgId);
    return NextResponse.json({ signalCount: frictionSignals.length, warnings });
  } catch (err) {
    console.error("Analysis failed:", err);
    return NextResponse.json({ error: "The analysis failed. Please try again." }, { status: 500 });
  }
}
