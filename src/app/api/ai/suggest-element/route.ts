import { NextRequest, NextResponse } from "next/server";
import { canEdit, getMemberFromRequest, viewOnly } from "@/lib/auth/member";

export async function POST(req: NextRequest) {
  const session = await getMemberFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canEdit(session)) return viewOnly();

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
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      messages: [{ role: "user", content: prompt }],
    });

    const suggestion = (message.content[0] as { type: string; text: string }).text.trim();
    return NextResponse.json({ suggestion });
  } catch (err) {
    console.error("AI suggest-element error:", err);
    return NextResponse.json({ error: "Failed to generate suggestion" }, { status: 500 });
  }
}
