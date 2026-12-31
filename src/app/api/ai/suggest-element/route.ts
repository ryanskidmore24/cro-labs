import { NextRequest, NextResponse } from "next/server";
import { CLAUDE_MODEL } from "@/lib/ai/models";
import { canEdit, getMemberFromRequest, viewOnly } from "@/lib/auth/member";
import { aiNotIncluded } from "@/lib/billing/ai";

export async function POST(req: NextRequest) {
  const session = await getMemberFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canEdit(session)) return viewOnly();
  const refused = await aiNotIncluded(session.orgId);
  if (refused) return refused;

  try {
    const { tagName, textContent, styles, attributes } = await req.json();
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "AI not configured" }, { status: 503 });

    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey });

    const prompt = `You are a CRO (conversion rate optimization) expert reviewing a specific element on an ecommerce page.

Element details:
- Tag: <${tagName}>
- Text content: "${textContent || '(none)'}"
- Key styles: ${JSON.stringify(styles || {})}
- Attributes: ${JSON.stringify(attributes || {})}

Give 2-3 short, specific, actionable suggestions to improve this element's conversion impact. Focus on copy, contrast, size, urgency, or clarity. Be direct and concise — each suggestion in one sentence. No bullet symbols, just plain numbered list.`;

    const message = await client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: prompt }],
    });

    const suggestion = message.content.map((block) => (block.type === "text" ? block.text : "")).join("").trim();
    if (!suggestion) throw new Error(`No suggestion: ${message.stop_reason}`);
    return NextResponse.json({ suggestion });
  } catch (err) {
    console.error("AI suggest-element error:", err);
    return NextResponse.json({ error: "Failed to generate suggestion" }, { status: 500 });
  }
}
